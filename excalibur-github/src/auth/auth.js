/**
 * Autenticação OAuth 2.0 com PKCE (authorization-code) no ArcGIS Enterprise.
 * Usa apenas o Client ID público. Nunca use Client Secret, tokens fixos ou API keys privadas no frontend.
 */
import OAuthInfo from "@arcgis/core/identity/OAuthInfo.js";
import esriId from "@arcgis/core/identity/IdentityManager.js";
import Portal from "@arcgis/core/portal/Portal.js";
import { env, authConfigured } from "../config/env.js";

let oauthInfo = null;
let expiryTimers = [];

const sharingUrl = () => `${env.portalUrl}/sharing`;

export function initAuth() {
  if (!authConfigured || oauthInfo) return;
  oauthInfo = new OAuthInfo({
    appId: env.clientId,
    portalUrl: env.portalUrl,
    flowType: "authorization-code", // PKCE
    popup: false,
    preserveUrlHash: true
  });
  // Registrar o OAuthInfo também conclui o retorno do redirect (?code=...) automaticamente.
  esriId.registerOAuthInfos([oauthInfo]);
}

/** Verifica se já existe sessão válida (sem forçar login). */
export async function checkSession() {
  if (!authConfigured) return null;
  initAuth();
  try {
    const credential = await esriId.checkSignInStatus(sharingUrl());
    return await buildSession(credential);
  } catch {
    return null;
  }
}

/** Redireciona para a página de login do portal (fluxo PKCE, popup: false). */
export async function signIn() {
  initAuth();
  const credential = await esriId.getCredential(sharingUrl(), { oAuthPopupConfirmation: false });
  return buildSession(credential);
}

export function signOut() {
  clearExpiryTimers();
  esriId.destroyCredentials();
  sessionStorage.removeItem("excalibur-demo-mode");
  window.location.replace(window.location.pathname);
}

async function buildSession(credential) {
  const portal = new Portal({ url: env.portalUrl, authMode: "immediate" });
  await portal.load();
  const user = portal.user;
  return {
    credential,
    portal,
    username: user?.username ?? credential.userId,
    fullName: user?.fullName || user?.username || credential.userId,
    expires: credential.expires
  };
}

/**
 * Agenda avisos de expiração da sessão.
 * @param {number} expires epoch ms
 * @param {{onWarning: Function, onExpired: Function}} handlers
 */
export function watchSessionExpiry(expires, { onWarning, onExpired }) {
  clearExpiryTimers();
  if (!expires) return;
  const now = Date.now();
  const warnAt = expires - 5 * 60 * 1000 - now;
  const expireAt = expires - now;
  if (warnAt > 0) expiryTimers.push(setTimeout(onWarning, warnAt));
  if (expireAt > 0) expiryTimers.push(setTimeout(onExpired, expireAt));
  else onExpired();
  // Renovação de credencial (ex.: novo login) reprograma os avisos
  const handle = esriId.on("credential-create", (e) => {
    handle.remove();
    watchSessionExpiry(e.credential?.expires, { onWarning, onExpired });
  });
}

function clearExpiryTimers() {
  expiryTimers.forEach(clearTimeout);
  expiryTimers = [];
}
