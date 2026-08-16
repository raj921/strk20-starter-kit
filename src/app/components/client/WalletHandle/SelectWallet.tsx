"use client";

import { useEffect, useState } from "react";
import {
  WalletAccountV6,
  constants as starknetConstants,
  validateAndParseAddress,
  walletV6,
} from "starknet";
import { WALLET_API } from "@starknet-io/types-js";
import { createStore, type Store } from "@starknet-io/get-starknet-discovery";
import type { WalletWithStarknetFeatures } from "@starknet-io/get-starknet-wallet-standard/features";
import styles from "../../../uni.module.css";
import { useStoreWallet } from "../../Wallet/walletContext";
import { sepoliaProvider } from "@/utils/constants";

function normalizeId(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function supportsStrk20(versions: string[]): boolean {
  return versions.some((version) => {
    const match = version.match(/^(\d+)\.(\d+)(?:\.(\d+))?/);
    if (!match) return false;
    const major = Number(match[1]);
    const minor = Number(match[2]);
    const patch = Number(match[3] ?? "0");
    return major > 0 || minor > 10 || (minor === 10 && patch >= 3);
  });
}

export default function SelectWallet({ variant = "hero" }: { variant?: "nav" | "hero" }) {
  const connect = useStoreWallet((state) => state.connect);
  const disconnect = useStoreWallet((state) => state.disconnect);
  const setPrivacyCapability = useStoreWallet((state) => state.setPrivacyCapability);
  const isConnected = useStoreWallet((state) => state.isConnected);
  const address = useStoreWallet((state) => state.address);

  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [wallets, setWallets] = useState<WalletWithStarknetFeatures[]>([]);

  useEffect(() => {
    const store: Store = createStore({ eip1193Adapters: [] });
    setWallets(store.getWallets().slice());
    const unsubscribe = store.subscribe((next) => setWallets(next.slice()));
    return () => unsubscribe();
  }, []);

  const pickable = wallets.filter((wallet) => !normalizeId(wallet.name).includes("metamask"));

  async function handleSelectedWallet(selectedWallet: WalletWithStarknetFeatures) {
    // starknet.js 10.4.0 resolves the v6 wallet-standard type through its own
    // compatibility package. The discovery package exposes the same runtime
    // shape through a sibling type copy, so keep this boundary explicit.
    type StarknetJsWallet = Parameters<typeof walletV6.supportedWalletApi>[0];
    const walletForStarknet = selectedWallet as unknown as StarknetJsWallet;
    const supportedVersions = (await walletV6.supportedWalletApi(walletForStarknet)) as string[];
    if (!supportsStrk20(supportedVersions)) {
      setPrivacyCapability("unsupported");
      throw new Error(
        `${selectedWallet.name} does not advertise STRK20 Wallet API 0.10.3 support. Use Ready for this demo.`,
      );
    }

    const chainId = (await walletV6.requestChainId(walletForStarknet)) as string;
    if (chainId !== starknetConstants.StarknetChainId.SN_SEPOLIA) {
      throw new Error("VeilOps is Sepolia-only right now. Switch your wallet to Starknet Sepolia and try again.");
    }

    const accounts = await walletV6.requestAccounts(walletForStarknet);
    if (!Array.isArray(accounts) || !accounts[0]) {
      throw new Error("The wallet did not return an account.");
    }
    const permissions = (await walletV6.getPermissions(walletForStarknet)) as WALLET_API.Permission[];
    if (!permissions.includes(WALLET_API.Permission.ACCOUNTS)) {
      throw new Error("Account permission was not granted.");
    }

    const walletAccount = await WalletAccountV6.connect(sepoliaProvider, walletForStarknet);
    connect({
      wallet: selectedWallet,
      walletAccount,
      address: validateAndParseAddress(accounts[0]),
      chain: chainId,
      walletApiVersions: supportedVersions,
    });
  }

  async function selectWallet(wallet: WalletWithStarknetFeatures) {
    setError("");
    setConnecting(true);
    try {
      await handleSelectedWallet(wallet);
      setPickerOpen(false);
    } catch (caught: unknown) {
      setError(caught instanceof Error ? caught.message : "Wallet connection failed.");
    } finally {
      setConnecting(false);
    }
  }

  const shortAddress = address ? `${address.slice(0, 7)}…${address.slice(-5)}` : "";
  const picker = pickerOpen ? (
    <div className={styles.modalOverlay} onClick={() => !connecting && setPickerOpen(false)}>
      <div className={styles.modal} onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="wallet-title">
        <div className={styles.modalHead}>
          <div>
            <span className={styles.eyebrow}>Wallet connection</span>
            <h2 className={styles.modalTitle} id="wallet-title">Choose a private rail</h2>
          </div>
          <button className={styles.modalClose} onClick={() => setPickerOpen(false)} aria-label="Close wallet picker" disabled={connecting}>×</button>
        </div>

        {pickable.length ? (
          <div className={styles.walletList}>
            {pickable.map((wallet) => (
              <button key={wallet.name} className={styles.walletRow} onClick={() => selectWallet(wallet)} disabled={connecting}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className={styles.walletIcon} src={wallet.icon} alt="" />
                <span className={styles.walletName}>{wallet.name}</span>
                <span className={styles.walletGo}>{connecting ? "…" : "↗"}</span>
              </button>
            ))}
          </div>
        ) : (
          <div className={styles.walletHint}>
            No Starknet wallet detected. Install <a href="https://www.ready.co/" target="_blank" rel="noreferrer">Ready</a> to test private actions.
          </div>
        )}
        {error ? <div className={styles.errorText} role="alert">{error}</div> : null}
      </div>
    </div>
  ) : null;

  if (variant === "nav" && isConnected && address) {
    return (
      <>
        <button className={styles.addrPill} onClick={disconnect} title="Disconnect wallet">
          <span className={styles.addrDot} />
          {shortAddress}
          <span className={styles.addrDisconnect}>Disconnect</span>
        </button>
        {picker}
      </>
    );
  }

  return (
    <>
      <button className={variant === "nav" ? styles.connectPill : styles.btnCta} onClick={() => { setError(""); setPickerOpen(true); }}>
        {variant === "nav" ? "Connect" : "Connect private wallet"}
        {variant !== "nav" ? <span className={styles.buttonIcon} aria-hidden="true">↗</span> : null}
      </button>
      {picker}
    </>
  );
}
