import { useCallback, useMemo, useState } from 'react';

const DEFAULT_AUTH_SERVER_URL = 'https://leo.aitradehk.com';

const INITIAL_AUTH_STATE = {
  loading: true,
  required: true,
  submitting: false,
  mode: 'login',
  error: '',
  user: null,
  serverUrl: DEFAULT_AUTH_SERVER_URL,
  forms: {
    loginEmail: '',
    loginPassword: '',
    registerUsername: '',
    registerEmail: '',
    registerPassword: ''
  }
};

export default function useAuth({ appendLog }) {
  const [authState, setAuthState] = useState(INITIAL_AUTH_STATE);

  const refreshAuthState = useCallback(async () => {
    const authApi = window.appAPI && window.appAPI.auth;
    if (!authApi) {
      setAuthState((prev) => ({ ...prev, loading: false, required: false, error: '' }));
      return { enabled: false, required: false, user: null, serverUrl: DEFAULT_AUTH_SERVER_URL };
    }

    setAuthState((prev) => ({ ...prev, loading: true }));

    let serverUrl = DEFAULT_AUTH_SERVER_URL;
    let token = '';
    try {
      if (typeof authApi.getServerUrl === 'function') {
        serverUrl = String(await authApi.getServerUrl() || DEFAULT_AUTH_SERVER_URL).trim() || DEFAULT_AUTH_SERVER_URL;
      }
      if (typeof authApi.getToken === 'function') {
        token = String(await authApi.getToken() || '').trim();
      }
    } catch {
      // ignore
    }

    let user = null;
    let required = !token;
    let error = '';

    if (token && typeof authApi.me === 'function') {
      try {
        const meResult = await authApi.me();
        if (meResult && meResult.ok && meResult.user) {
          user = meResult.user;
          required = false;
        } else {
          required = true;
          error = meResult && meResult.message ? String(meResult.message) : '登录已失效，请重新登录。';
        }
      } catch {
        required = true;
        error = '登录状态校验失败，请重新登录。';
      }
    }

    setAuthState((prev) => ({
      ...prev,
      loading: false,
      required,
      error,
      user,
      serverUrl
    }));

    return { enabled: true, token, user, required, error, serverUrl };
  }, []);

  const setAuthMode = useCallback((mode) => {
    setAuthState((prev) => ({
      ...prev,
      mode: mode === 'register' ? 'register' : 'login',
      error: ''
    }));
  }, []);

  const setAuthServerUrl = useCallback((serverUrl) => {
    setAuthState((prev) => ({ ...prev, serverUrl: String(serverUrl || ''), error: '' }));
  }, []);

  const setAuthField = useCallback((field, value) => {
    setAuthState((prev) => ({
      ...prev,
      forms: {
        ...prev.forms,
        [field]: value
      },
      error: ''
    }));
  }, []);

  const submitAuth = useCallback(async () => {
    const authApi = window.appAPI && window.appAPI.auth;
    if (!authApi || typeof authApi.login !== 'function' || typeof authApi.register !== 'function') {
      setAuthState((prev) => ({ ...prev, error: '当前 openInstall 版本不支持登录。' }));
      return { ok: false, message: '当前 openInstall 版本不支持登录。' };
    }

    const authMode = authState.mode === 'register' ? 'register' : 'login';
    const forms = authState.forms || {};
    const serverUrl = String(authState.serverUrl || '').trim() || DEFAULT_AUTH_SERVER_URL;
    const username = String(forms.registerUsername || '').trim();
    const loginEmail = String(forms.loginEmail || '').trim();
    const registerEmail = String(forms.registerEmail || '').trim();
    const loginPassword = String(forms.loginPassword || '');
    const registerPassword = String(forms.registerPassword || '');

    setAuthState((prev) => ({ ...prev, submitting: true, error: '' }));

    try {
      if (typeof authApi.setServerUrl === 'function') {
        await authApi.setServerUrl(serverUrl);
      }

      const result = authMode === 'register'
        ? await authApi.register({ username, email: registerEmail, password: registerPassword, serverUrl })
        : await authApi.login({ email: loginEmail, password: loginPassword, serverUrl });

      if (!result || !result.ok) {
        const message = result && result.message ? result.message : authMode === 'register' ? '注册失败。' : '登录失败。';
        setAuthState((prev) => ({ ...prev, submitting: false, error: message }));
        return { ok: false, message };
      }

      let user = result.user || null;
      if (!user && typeof authApi.me === 'function') {
        const meResult = await authApi.me();
        if (meResult && meResult.ok && meResult.user) user = meResult.user;
      }

      setAuthState((prev) => ({
        ...prev,
        submitting: false,
        required: false,
        error: '',
        user,
        serverUrl,
        forms: {
          ...prev.forms,
          loginPassword: '',
          registerPassword: ''
        }
      }));

      appendLog(authMode === 'register' ? '注册成功。' : '登录成功。');
      return { ok: true, user };
    } catch (err) {
      const message = err.message || '认证请求失败。';
      setAuthState((prev) => ({ ...prev, submitting: false, error: message }));
      return { ok: false, message };
    }
  }, [appendLog, authState.forms, authState.mode, authState.serverUrl]);

  const logout = useCallback(async () => {
    const authApi = window.appAPI && window.appAPI.auth;
    if (authApi && typeof authApi.clearToken === 'function') {
      await authApi.clearToken();
    }
    setAuthState((prev) => ({
      ...prev,
      required: true,
      error: '',
      user: null,
      submitting: false,
      loading: false
    }));
    appendLog('已退出登录。');
    return { ok: true };
  }, [appendLog]);

  const auth = useMemo(() => ({
    loading: authState.loading,
    required: authState.required,
    submitting: authState.submitting,
    mode: authState.mode,
    error: authState.error,
    user: authState.user,
    serverUrl: authState.serverUrl,
    forms: authState.forms,
    isLoggedIn: Boolean(authState.user)
  }), [authState]);

  return {
    auth,
    refreshAuthState,
    setAuthMode,
    setAuthServerUrl,
    setAuthField,
    submitAuth,
    logout
  };
}
