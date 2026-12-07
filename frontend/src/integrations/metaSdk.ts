export interface FacebookLoginAuthResponse {
  code?: string;
  accessToken?: string;
}

export interface FacebookLoginResponse {
  status?: string;
  authResponse?: FacebookLoginAuthResponse | null;
}

export interface FacebookSdkApi {
  init: (params: {
    appId: string;
    autoLogAppEvents?: boolean;
    xfbml?: boolean;
    version: string;
  }) => void;
  login: (
    callback: (response: FacebookLoginResponse) => void,
    options: {
      config_id: string;
      response_type: 'code';
      override_default_response_type: boolean;
      extras: {
        sessionInfoVersion: '3';
        featureType?: string;
      };
    },
  ) => void;
}

declare global {
  interface Window {
    FB?: FacebookSdkApi;
    fbAsyncInit?: () => void;
  }
}

export type EmbeddedSignupPopupResult =
  | {
      status: 'CODE_RECEIVED';
      authorizationCode: string;
      hintWabaId?: string;
      hintPhoneNumberId?: string;
      hintBusinessId?: string;
    }
  | {
      status: 'CANCELLED';
      reason: string;
    }
  | {
      status: 'FAILED';
      code:
        'SDK_LOAD_FAILED' | 'POPUP_BLOCKED' | 'MISSING_AUTH_CODE' | 'META_EMBEDDED_SIGNUP_ERROR';
      message: string;
    };

const ALLOWED_META_ORIGINS = new Set(['https://www.facebook.com', 'https://web.facebook.com']);
const SDK_SCRIPT_ID = 'facebook-jssdk';
const SDK_LOAD_TIMEOUT_MS = 10000;
const LOGIN_RESPONSE_TIMEOUT_MS = 180000;

let sdkLoadPromise: Promise<FacebookSdkApi> | null = null;
let initializedAppKey: string | null = null;

export function resetMetaSdkLoaderForTests(): void {
  sdkLoadPromise = null;
  initializedAppKey = null;
}

export async function loadMetaFacebookSdk(
  appId: string,
  graphApiVersion: string,
): Promise<FacebookSdkApi> {
  const targetAppKey = `${appId}:${graphApiVersion}`;

  if (window.FB) {
    if (initializedAppKey !== targetAppKey) {
      window.FB.init({
        appId,
        autoLogAppEvents: true,
        xfbml: true,
        version: graphApiVersion,
      });
      initializedAppKey = targetAppKey;
    }
    return window.FB;
  }

  if (sdkLoadPromise) {
    const sdk = await sdkLoadPromise;
    if (initializedAppKey !== targetAppKey) {
      sdk.init({
        appId,
        autoLogAppEvents: true,
        xfbml: true,
        version: graphApiVersion,
      });
      initializedAppKey = targetAppKey;
    }
    return sdk;
  }

  sdkLoadPromise = new Promise<FacebookSdkApi>((resolve, reject) => {
    const timeoutId = window.setTimeout(() => {
      sdkLoadPromise = null;
      reject(
        new Error(
          'Meta JavaScript SDK timed out while loading. Disable ad blockers or script blockers and try again.',
        ),
      );
    }, SDK_LOAD_TIMEOUT_MS);

    window.fbAsyncInit = () => {
      window.clearTimeout(timeoutId);
      if (!window.FB) {
        sdkLoadPromise = null;
        reject(new Error('Meta JavaScript SDK failed to initialize.'));
        return;
      }
      window.FB.init({
        appId,
        autoLogAppEvents: true,
        xfbml: true,
        version: graphApiVersion,
      });
      initializedAppKey = targetAppKey;
      resolve(window.FB);
    };

    const existingScript = document.getElementById(SDK_SCRIPT_ID);
    if (existingScript) {
      return;
    }

    const script = document.createElement('script');
    script.id = SDK_SCRIPT_ID;
    script.async = true;
    script.defer = true;
    script.crossOrigin = 'anonymous';
    script.src = 'https://connect.facebook.net/en_US/sdk.js';
    script.onerror = () => {
      window.clearTimeout(timeoutId);
      sdkLoadPromise = null;
      script.remove();
      reject(
        new Error(
          'Unable to load the official Meta SDK (https://connect.facebook.net/en_US/sdk.js). Check network connectivity or browser tracking blockers.',
        ),
      );
    };

    document.body.appendChild(script);
  });

  return sdkLoadPromise;
}

export async function launchWhatsAppEmbeddedSignup(options: {
  appId: string;
  configId: string;
  graphApiVersion: string;
}): Promise<EmbeddedSignupPopupResult> {
  let sdk: FacebookSdkApi;
  try {
    sdk = await loadMetaFacebookSdk(options.appId, options.graphApiVersion);
  } catch (error) {
    return {
      status: 'FAILED',
      code: 'SDK_LOAD_FAILED',
      message:
        error instanceof Error
          ? error.message
          : 'Failed to load Meta WhatsApp Embedded Signup SDK.',
    };
  }

  return new Promise<EmbeddedSignupPopupResult>((resolve) => {
    let settled = false;
    let hintWabaId: string | undefined;
    let hintPhoneNumberId: string | undefined;
    let hintBusinessId: string | undefined;
    let cancelStep: string | undefined;
    let embeddedErrorMessage: string | undefined;

    const cleanup = () => {
      window.removeEventListener('message', handleMessage);
      window.clearTimeout(loginTimeoutId);
    };

    const settleOnce = (result: EmbeddedSignupPopupResult) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };

    const handleMessage = (event: MessageEvent) => {
      if (!ALLOWED_META_ORIGINS.has(event.origin)) {
        return;
      }

      try {
        const payload =
          typeof event.data === 'string'
            ? (JSON.parse(event.data) as Record<string, unknown>)
            : (event.data as Record<string, unknown> | null);

        if (!payload || payload.type !== 'WA_EMBEDDED_SIGNUP') {
          return;
        }

        const eventName = typeof payload.event === 'string' ? payload.event : '';
        const data = (payload.data ?? {}) as Record<string, unknown>;

        if (eventName === 'FINISH' || eventName === 'FINISH_ONLY_WABA') {
          if (typeof data.waba_id === 'string' && data.waba_id) hintWabaId = data.waba_id;
          if (typeof data.phone_number_id === 'string' && data.phone_number_id) {
            hintPhoneNumberId = data.phone_number_id;
          }
          if (typeof data.business_id === 'string' && data.business_id) {
            hintBusinessId = data.business_id;
          }
        } else if (eventName === 'CANCEL') {
          cancelStep =
            typeof data.current_step === 'string' ? data.current_step : 'embedded_signup';
        } else if (eventName === 'ERROR') {
          embeddedErrorMessage =
            typeof data.error_message === 'string'
              ? data.error_message
              : 'Meta Embedded Signup reported an error during setup.';
        }
      } catch {
        // Ignore unrelated cross-origin postMessage frames
      }
    };

    const loginTimeoutId = window.setTimeout(() => {
      settleOnce({
        status: 'FAILED',
        code: 'POPUP_BLOCKED',
        message:
          'Meta Embedded Signup popup did not complete or may have been blocked by your browser. Allow popups for this site and try again.',
      });
    }, LOGIN_RESPONSE_TIMEOUT_MS);

    window.addEventListener('message', handleMessage);

    try {
      sdk.login(
        (response) => {
          if (embeddedErrorMessage) {
            settleOnce({
              status: 'FAILED',
              code: 'META_EMBEDDED_SIGNUP_ERROR',
              message: embeddedErrorMessage,
            });
            return;
          }

          const code = response?.authResponse?.code;
          if (code && code.trim().length > 0) {
            settleOnce({
              status: 'CODE_RECEIVED',
              authorizationCode: code.trim(),
              hintWabaId,
              hintPhoneNumberId,
              hintBusinessId,
            });
            return;
          }

          if (
            cancelStep ||
            response?.status === 'unknown' ||
            response?.status === 'not_authorized'
          ) {
            settleOnce({
              status: 'CANCELLED',
              reason: cancelStep
                ? `WhatsApp setup cancelled during step (${cancelStep}).`
                : 'Meta authorization popup was closed before completing setup.',
            });
            return;
          }

          settleOnce({
            status: 'FAILED',
            code: 'MISSING_AUTH_CODE',
            message:
              'Meta did not return an authorization code. Confirm popups are allowed and grant all requested WhatsApp Business permissions.',
          });
        },
        {
          config_id: options.configId,
          response_type: 'code',
          override_default_response_type: true,
          extras: {
            sessionInfoVersion: '3',
          },
        },
      );
    } catch {
      settleOnce({
        status: 'FAILED',
        code: 'POPUP_BLOCKED',
        message:
          'Unable to open the Meta Embedded Signup popup. Please allow popups in your browser settings and retry.',
      });
    }
  });
}

export const metaEmbeddedSignupSdk = {
  launchWhatsAppEmbeddedSignup,
};
