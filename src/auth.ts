import type { Farmer } from "./data";

export type AccountRole = "admin" | "staff" | "farmer";

export type AuthUser = {
  id: string;
  role: AccountRole;
  email: string | null;
  farmerId: string | null;
  mustChangePassword: boolean;
  farmer: Farmer | null;
};

const apiBaseUrl = import.meta.env.VITE_ASMS_API_URL?.trim().replace(/\/+$/, "");

export function apiUrl(url: string): string {
  return new URL(url, apiBaseUrl ? `${apiBaseUrl}/` : window.location.origin).toString();
}

export async function apiRequest<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has("Accept")) headers.set("Accept", "application/json");
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const method = (init.method || "GET").toUpperCase();
  const isSafeRead = method === "GET" || method === "HEAD";

  let lastError: Error | null = null;
  const maxAttempts = isSafeRead ? 3 : 1;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const response = await fetch(apiUrl(url), { ...init, headers, credentials: "include" });
    const rawText = await response.text();
    const trimmed = rawText.trim();

    if (!trimmed) {
      if (response.ok) return {} as T;
      throw new Error(`ASMS request failed (${response.status}).`);
    }

    let payload: unknown;
    try {
      payload = JSON.parse(trimmed);
    } catch {
      const isHtml = /^<!doctype/i.test(trimmed) || /^<html/i.test(trimmed);
      lastError = new Error(
        isHtml
          ? "The server is restarting or your session needs a reload. Please refresh the page and try again."
          : `ASMS returned an unexpected response (${response.status}).`,
      );
      if (isSafeRead && attempt < maxAttempts - 1) {
        await new Promise((resolve) => setTimeout(resolve, 450 * (attempt + 1)));
        continue;
      }
      throw lastError;
    }

    if (!response.ok) {
      const message = typeof payload === "object" && payload !== null && "error" in payload && typeof payload.error === "string"
        ? payload.error
        : `ASMS request failed (${response.status}).`;
      throw new Error(message);
    }
    return payload as T;
  }

  throw lastError || new Error("ASMS request could not be completed.");
}

export function isAuthUser(value: unknown): value is AuthUser {
  if (typeof value !== "object" || value === null || !("role" in value) || !("id" in value)) return false;
  return ["admin", "staff", "farmer"].includes(String(value.role)) && typeof value.id === "string";
}
