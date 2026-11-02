// RemoteAI IDE API Client

export const API_BASE = "";

export function getAuthToken() {
  const urlParams = new URLSearchParams(window.location.search);
  const paramToken = urlParams.get("token");
  if (paramToken) {
    localStorage.setItem("devbot_token", paramToken);
    return paramToken;
  }
  return localStorage.getItem("devbot_token") || "";
}

export function setAuthToken(token) {
  if (token) {
    localStorage.setItem("devbot_token", token);
  } else {
    localStorage.removeItem("devbot_token");
  }
}

export async function apiCall(endpoint, method = "GET", body = null) {
  try {
    const headers = { "Content-Type": "application/json" };
    
    // 1. Attach Telegram initData if inside Telegram Mini App
    if (window.Telegram?.WebApp?.initData) {
      headers["x-telegram-init-data"] = window.Telegram.WebApp.initData;
    }
    
    // 2. Attach Bearer Token if present
    const token = getAuthToken();
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
      headers["x-devbot-token"] = token;
    }

    const options = { method, headers };
    if (body) {
      options.body = JSON.stringify(body);
    }

    const res = await fetch(`${API_BASE}${endpoint}`, options);
    if (res.status === 401) {
      return { error: "Unauthorized", status: 401 };
    }
    return await res.json();
  } catch (err) {
    console.error(`API Error on ${endpoint}:`, err);
    return { error: err.message, status: 500 };
  }
}
