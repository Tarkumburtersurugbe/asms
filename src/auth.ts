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

export async function apiRequest<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const response = await fetch(url, { ...init, headers, credentials: "same-origin" });
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error(`ASMS returned an unreadable response (${response.status}).`);
  }
  if (!response.ok) {
    const message = typeof payload === "object" && payload !== null && "error" in payload && typeof payload.error === "string"
      ? payload.error
      : `ASMS request failed (${response.status}).`;
    throw new Error(message);
  }
  return payload as T;
}

export function isAuthUser(value: unknown): value is AuthUser {
  if (typeof value !== "object" || value === null || !("role" in value) || !("id" in value)) return false;
  return ["admin", "staff", "farmer"].includes(String(value.role)) && typeof value.id === "string";
}
