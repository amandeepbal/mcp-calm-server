import { join } from 'node:path';
import {
  AuthBroker,
  type TokenProviderFactory,
} from '@mcp-abap-adt/auth-broker';
import {
  AuthorizationCodeProvider,
  ClientCredentialsProvider,
} from '@mcp-abap-adt/auth-providers';
import { XsuaaSessionStore } from '@mcp-abap-adt/auth-stores';
import type { IAuthorizationStrategy } from '@mcp-abap-adt/interfaces-auth';
import type { ISessionStore } from '@mcp-abap-adt/interfaces-auth-sap';
import type { ILogger } from '@mcp-abap-adt/interfaces-utils';
import type { CalmAuthFlow, ICalmServerConfig } from '../config';
import { buildLegacyShimStore } from './legacyEnvShim';
import { TargetUrlSessionStore } from './targetUrlSessionStore';

/**
 * The `mcp-auth` command that writes the session file for `destination`,
 * with the flag the flow needs: `--browser auto` opens the IdP (SSO) login
 * for authorization_code, `--credential` needs none for client_credentials.
 */
export function mcpAuthCommand(
  destination: string,
  flow: CalmAuthFlow,
  sessionDir?: string,
): string {
  const file =
    !sessionDir || sessionDir === process.cwd()
      ? `./${destination}.env`
      : join(sessionDir, `${destination}.env`);
  const output = /\s/.test(file) ? JSON.stringify(file) : file;
  const mode =
    flow === 'authorization_code' ? '--browser auto' : '--credential';
  return `npx -p @mcp-abap-adt/auth-broker-cli mcp-auth --service-key ./sk.json --output ${output} --type xsuaa ${mode}`;
}

/**
 * The authorization_code flow needs an interactive login this server cannot
 * conduct: it talks over stdio and nobody reads its stderr while a tool call
 * waits. Thrown by the provider's authorization strategy when the session has
 * no refresh token or the identity provider refuses the one it has; the broker
 * hands it back unchanged, so the caller can catch it by class or `code`.
 */
export class LoginRequiredError extends Error {
  readonly code = 'LOGIN_REQUIRED';

  constructor(
    readonly destination: string,
    sessionDir?: string,
  ) {
    super(
      `[calm-mcp] Login required for destination "${destination}": the session holds no ` +
        `usable refresh token, and this server does not open a browser. ` +
        `Run '${mcpAuthCommand(destination, 'authorization_code', sessionDir)}' ` +
        `and restart the server.`,
    );
    this.name = 'LoginRequiredError';
  }
}

/**
 * An authorization strategy that refuses every login. auth-broker 3 dropped
 * `allowBrowserAuth`; its migration note puts the refusal here instead.
 */
export function refuseLogin(
  destination: string,
  sessionDir?: string,
): IAuthorizationStrategy<string> {
  return {
    authorize: async () => {
      throw new LoginRequiredError(destination, sessionDir);
    },
  };
}

interface IUaaCredentials {
  uaaUrl: string;
  clientId: string;
  clientSecret: string;
}

/**
 * The session store the server keeps its tokens in.
 *
 * Built with an empty `defaultServiceUrl`: `XsuaaSessionStore` writes that
 * default into a session it creates, so `CALM_BASE_URL` given here landed in
 * `{destination}.env` as `XSUAA_MCP_URL` on the first token write. The broker
 * learns the URL from `TargetUrlSessionStore` on reads; the file needs none.
 */
export function createSessionStore(
  directory: string,
  logger?: ILogger,
): XsuaaSessionStore {
  return new XsuaaSessionStore(directory, '', logger);
}

/**
 * Assemble an `AuthBroker` from server config.
 *
 * - Session store: the legacy `SafeXsuaaSessionStore` shim when the `.env`
 *   still inlines `CALM_UAA_*`, otherwise the file-based `XsuaaSessionStore`
 *   rooted at `config.sessionDir` (cwd by default; `{destination}.env`,
 *   written by `mcp-auth`). Either one
 *   is wrapped in `TargetUrlSessionStore`, which answers `CALM_BASE_URL` as
 *   the session's `serviceUrl` without writing it into the session.
 * - Provider: a factory, so the broker seeds it with what the session holds —
 *   the refresh token for the authorization_code flow, and the last token.
 *   `ClientCredentialsProvider` or `AuthorizationCodeProvider` per
 *   `config.authFlow`; the latter with a strategy that refuses to log in (see
 *   `LoginRequiredError`): interactive login is the `mcp-auth` CLI's job.
 * - UAA credentials: for client_credentials inline config wins, else the
 *   session's; for authorization_code the session's win, since its refresh
 *   token belongs to that client, and the shim is never used. Checked here so
 *   a missing one fails at startup with the `mcp-auth` hint, not on the
 *   first tool call.
 */
export async function buildAuthBroker(
  config: ICalmServerConfig,
  logger?: ILogger,
): Promise<AuthBroker> {
  const userFlow = config.authFlow === 'authorization_code';
  // The in-memory shim holds no refresh token, so authorization_code over it
  // ended every call in LOGIN_REQUIRED while CALM_UAA_* stayed in .env. The
  // user flow always reads the session file mcp-auth wrote.
  const shimStore = userFlow ? null : await buildLegacyShimStore(config);
  const ownStore: ISessionStore =
    shimStore ?? createSessionStore(config.sessionDir ?? process.cwd(), logger);

  const sessionAuth = await ownStore.getAuthorizationConfig(config.destination);
  const inline = {
    uaaUrl: config.uaaUrl,
    uaaClientId: config.uaaClientId,
    uaaClientSecret: config.uaaClientSecret,
  };
  // A refresh token can only be redeemed by the client it was issued to, so
  // for the user flow the session's credentials win over inline ones.
  const [first, second] = userFlow
    ? [sessionAuth, inline]
    : [inline, sessionAuth];
  const uaaUrl = first?.uaaUrl || second?.uaaUrl;
  const clientId = first?.uaaClientId || second?.uaaClientId;
  const clientSecret = first?.uaaClientSecret || second?.uaaClientSecret;

  if (
    userFlow &&
    config.uaaClientId &&
    sessionAuth?.uaaClientId &&
    sessionAuth.uaaClientId !== config.uaaClientId
  ) {
    logger?.warn(
      `[calm-mcp] CALM_UAA_CLIENT_ID in .env differs from the client in ${config.destination}.env; ` +
        'authorization_code uses the session file. Remove CALM_UAA_* from .env.',
    );
  }

  if (!uaaUrl || !clientId || !clientSecret) {
    throw new Error(
      `[calm-mcp] UAA credentials missing for destination "${config.destination}". ` +
        `Either inline CALM_UAA_URL/CALM_UAA_CLIENT_ID/CALM_UAA_CLIENT_SECRET in .env, ` +
        `or run '${mcpAuthCommand(config.destination, config.authFlow, config.sessionDir)}' first.`,
    );
  }
  const credentials: IUaaCredentials = { uaaUrl, clientId, clientSecret };

  const provider: TokenProviderFactory = (
    destination,
    authConfig,
    connConfig,
  ) =>
    config.authFlow === 'authorization_code'
      ? new AuthorizationCodeProvider({
          ...credentials,
          accessToken: connConfig.authorizationToken,
          refreshToken: authConfig?.refreshToken,
          authorization: refuseLogin(destination, config.sessionDir),
          logger,
        })
      : new ClientCredentialsProvider(credentials);

  return new AuthBroker(
    {
      sessionStore: new TargetUrlSessionStore(ownStore, config.baseUrl),
      provider,
    },
    logger,
  );
}
