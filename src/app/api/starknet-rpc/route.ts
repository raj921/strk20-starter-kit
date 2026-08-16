import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_REQUEST_BYTES = 100_000;

type JsonRpcRequest = {
  jsonrpc: "2.0";
  method: string;
  params?: unknown;
  id?: string | number | null;
};

function isJsonRpcRequest(value: unknown): value is JsonRpcRequest {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  return (
    candidate.jsonrpc === "2.0" &&
    typeof candidate.method === "string" &&
    candidate.method.length > 0 &&
    candidate.method.length <= 128 &&
    (candidate.id === undefined ||
      candidate.id === null ||
      typeof candidate.id === "string" ||
      typeof candidate.id === "number")
  );
}

function rpcError(status: number, message: string) {
  return NextResponse.json({ error: message }, { status });
}

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (origin && origin !== request.nextUrl.origin) {
    return rpcError(403, "Cross-origin requests are not allowed.");
  }

  const endpoint = process.env.STARKNET_SEPOLIA_RPC_URL;
  if (!endpoint) {
    return rpcError(503, "Sepolia RPC is not configured.");
  }

  try {
    const url = new URL(endpoint);
    if (url.protocol !== "https:") {
      return rpcError(500, "Sepolia RPC must use HTTPS.");
    }
  } catch {
    return rpcError(500, "Sepolia RPC URL is invalid.");
  }

  const body = await request.text();
  if (new TextEncoder().encode(body).byteLength > MAX_REQUEST_BYTES) {
    return rpcError(413, "RPC request is too large.");
  }

  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    return rpcError(400, "RPC request must be valid JSON.");
  }

  if (!isJsonRpcRequest(payload)) {
    return rpcError(400, "RPC request has an invalid JSON-RPC shape.");
  }

  try {
    const upstream = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
    const response = await upstream.text();

    return new NextResponse(response, {
      status: upstream.status,
      headers: {
        "content-type": upstream.headers.get("content-type") ?? "application/json",
        "cache-control": "no-store",
      },
    });
  } catch {
    return rpcError(502, "Sepolia RPC is temporarily unavailable.");
  }
}
