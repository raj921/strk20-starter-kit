import { RpcProvider } from "starknet";

export const STRK_TOKEN_ADDRESS =
  "0x04718f5a0fc34cc1af16a1cdee98ffb20c31f5cd61d6ab07201858f4287c938d";

// The app only talks to this same-origin route. Its upstream URL and Alchemy
// key remain server-side in STARKNET_SEPOLIA_RPC_URL.
export const SEPOLIA_RPC_PATH = "/api/starknet-rpc";
export const sepoliaProvider = new RpcProvider({ nodeUrl: SEPOLIA_RPC_PATH });
