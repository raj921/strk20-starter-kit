"use client";

import { create } from "zustand";
import type { WalletAccountV6 } from "starknet";
import type { WalletWithStarknetFeatures } from "@starknet-io/get-starknet-wallet-standard/features";

export type PrivacyCapability = "unknown" | "supported" | "unsupported";

interface WalletState {
  wallet: WalletWithStarknetFeatures | undefined;
  walletAccount: WalletAccountV6 | undefined;
  address: string;
  chain: string;
  walletApiVersions: string[];
  privacyCapability: PrivacyCapability;
  isConnected: boolean;
  connect: (state: {
    wallet: WalletWithStarknetFeatures;
    walletAccount: WalletAccountV6;
    address: string;
    chain: string;
    walletApiVersions: string[];
  }) => void;
  setPrivacyCapability: (capability: PrivacyCapability) => void;
  disconnect: () => void;
}

const disconnectedState = {
  wallet: undefined,
  walletAccount: undefined,
  address: "",
  chain: "",
  walletApiVersions: [],
  privacyCapability: "unknown" as PrivacyCapability,
  isConnected: false,
};

export const useStoreWallet = create<WalletState>()((set) => ({
  ...disconnectedState,
  connect: ({ wallet, walletAccount, address, chain, walletApiVersions }) =>
    set({
      wallet,
      walletAccount,
      address,
      chain,
      walletApiVersions,
      privacyCapability: "supported",
      isConnected: true,
    }),
  setPrivacyCapability: (privacyCapability) => set({ privacyCapability }),
  disconnect: () => set(disconnectedState),
}));
