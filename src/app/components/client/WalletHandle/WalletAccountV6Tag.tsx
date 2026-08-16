"use client";

import { useMemo, useState } from "react";
import { num, validateAndParseAddress } from "starknet";
import type { WALLET_API } from "@starknet-io/types-js";
import styles from "../../../uni.module.css";
import SelectWallet from "./SelectWallet";
import { useStoreWallet } from "../../Wallet/walletContext";
import { sepoliaProvider, STRK_TOKEN_ADDRESS } from "@/utils/constants";
import {
  DEMO_POLICY,
  evaluatePolicy,
  formatStrkAmount,
  parseStrkAmount,
  type PolicyVerdict,
  type TreasuryRequest,
  type TreasuryRequestStatus,
} from "@/features/treasury/policy";

type TransactionState = {
  status: "idle" | "awaiting_wallet" | "submitted" | "confirmed" | "failed";
  title: string;
  note?: string;
  txHash?: string;
};

type WaitResult =
  | { kind: "receipt"; receipt: any }
  | { kind: "timeout" };

type ActionOutcome = {
  status: "confirmed" | "failed" | "pending";
  txHash?: string;
};

const initialTransaction: TransactionState = { status: "idle", title: "No recent transaction" };
const EXPLORER = "https://sepolia.voyager.online/tx/";

function readableError(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : "The wallet could not complete that action.";
}

function shortHash(hash: string): string {
  return `${hash.slice(0, 8)}…${hash.slice(-6)}`;
}

function amountFromBalance(raw: unknown): bigint | null {
  const value = typeof raw === "object" && raw !== null && "value" in raw ? (raw as { value: unknown }).value : raw;
  if (!Array.isArray(value)) return null;

  for (const entry of value) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    const token = record.token ?? record.token_address ?? record["0"];
    const amount = record.amount ?? record.balance ?? record["1"];
    try {
      if (token !== undefined && BigInt(String(token)) === BigInt(STRK_TOKEN_ADDRESS)) {
        return BigInt(String(amount));
      }
    } catch {
      continue;
    }
  }
  return null;
}

function receiptSucceeded(receipt: any): boolean {
  const value = receipt?.value ?? receipt;
  return value?.execution_status !== "REVERTED" && value?.finality_status !== "REJECTED";
}

async function waitForSepolia(txHash: string): Promise<WaitResult> {
  return Promise.race([
    sepoliaProvider
      .waitForTransaction(txHash, { retries: 30, retryInterval: 3000 })
      .then((receipt) => ({ kind: "receipt" as const, receipt })),
    new Promise<{ kind: "timeout" }>((resolve) => {
      setTimeout(() => resolve({ kind: "timeout" }), 90_000);
    }),
  ]);
}

function policyStatusCopy(status: TreasuryRequestStatus): string {
  if (status === "awaiting_review") return "Awaiting second operator";
  if (status === "approved") return "Approved for private signing";
  if (status === "submitting") return "Submitting through private rail";
  if (status === "confirmed") return "Confirmed on Sepolia";
  if (status === "failed") return "Needs attention";
  return "Draft request";
}

export default function WalletAccountV6Tag() {
  const walletAccount = useStoreWallet((state) => state.walletAccount);
  const connectedAddress = useStoreWallet((state) => state.address);
  const isConnected = useStoreWallet((state) => state.isConnected);
  const chain = useStoreWallet((state) => state.chain);
  const privacyCapability = useStoreWallet((state) => state.privacyCapability);
  const walletApiVersions = useStoreWallet((state) => state.walletApiVersions);

  const [fundAmount, setFundAmount] = useState("5");
  const [unshieldAmount, setUnshieldAmount] = useState("1");
  const [recipient, setRecipient] = useState("");
  const [requestAmount, setRequestAmount] = useState("2");
  const [purpose, setPurpose] = useState("September contributor grant");
  const [request, setRequest] = useState<TreasuryRequest | null>(null);
  const [committedAmount, setCommittedAmount] = useState(0n);
  const [privateBalance, setPrivateBalance] = useState<bigint | null>(null);
  const [balanceStatus, setBalanceStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [balanceMessage, setBalanceMessage] = useState("");
  const [policyMessage, setPolicyMessage] = useState("");
  const [transaction, setTransaction] = useState<TransactionState>(initialTransaction);

  const draftVerdict: PolicyVerdict = useMemo(
    () => evaluatePolicy({ recipient, amount: requestAmount, purpose, alreadyCommitted: committedAmount }),
    [recipient, requestAmount, purpose, committedAmount],
  );
  const walletReady = isConnected && Boolean(walletAccount) && privacyCapability === "supported";
  const shortAddress = connectedAddress ? `${connectedAddress.slice(0, 8)}…${connectedAddress.slice(-6)}` : "Not connected";
  const remainingBudget = DEMO_POLICY.periodCap - committedAmount;

  async function submitActions(actions: WALLET_API.STRK20_ACTION[], label: string): Promise<ActionOutcome> {
    if (!walletAccount) {
      setTransaction({ status: "failed", title: "Connect a private wallet first" });
      return { status: "failed" };
    }

    setTransaction({ status: "awaiting_wallet", title: `Confirm ${label} in your wallet` });
    let transactionHash: string;
    try {
      const result = await walletAccount.strk20InvokeTransaction(actions);
      transactionHash = result.transaction_hash;
    } catch (error: unknown) {
      setTransaction({ status: "failed", title: "Wallet action was not submitted", note: readableError(error) });
      return { status: "failed" };
    }

    setTransaction({ status: "submitted", title: "Private action submitted", txHash: transactionHash });
    try {
      const result = await waitForSepolia(transactionHash);
      if (result.kind === "timeout") {
        setTransaction({
          status: "submitted",
          title: "Submitted — confirmation is still pending",
          txHash: transactionHash,
          note: "The explorer is the source of truth while the RPC catches up.",
        });
        return { status: "pending", txHash: transactionHash };
      }
      if (!receiptSucceeded(result.receipt)) {
        setTransaction({ status: "failed", title: "The private action reverted", txHash: transactionHash });
        return { status: "failed", txHash: transactionHash };
      }
      setTransaction({ status: "confirmed", title: "Private action confirmed", txHash: transactionHash });
      return { status: "confirmed", txHash: transactionHash };
    } catch (error: unknown) {
      setTransaction({
        status: "submitted",
        title: "Submitted — confirmation is still pending",
        txHash: transactionHash,
        note: readableError(error),
      });
      return { status: "pending", txHash: transactionHash };
    }
  }

  async function fundTreasury() {
    const amount = parseStrkAmount(fundAmount);
    if (!amount || amount <= 0n) {
      setTransaction({ status: "failed", title: "Enter a valid funding amount", note: "Use STRK with up to 18 decimals." });
      return;
    }
    await submitActions([{ type: "deposit", token: STRK_TOKEN_ADDRESS, amount: num.toHex(amount) }], `fund ${formatStrkAmount(amount)} STRK`);
  }

  async function refreshPrivateBalance() {
    if (!walletAccount) {
      setBalanceStatus("error");
      setBalanceMessage("Connect a privacy-capable wallet to request its shielded balance.");
      return;
    }
    setBalanceStatus("loading");
    setBalanceMessage("");
    try {
      const result = await walletAccount.strk20Balances([STRK_TOKEN_ADDRESS]);
      const amount = amountFromBalance(result);
      setPrivateBalance(amount);
      setBalanceStatus("ready");
      if (amount === null) setBalanceMessage("The wallet did not return a readable STRK balance.");
    } catch (error: unknown) {
      setBalanceStatus("error");
      setBalanceMessage(readableError(error));
    }
  }

  async function unshieldTreasury() {
    const amount = parseStrkAmount(unshieldAmount);
    if (!amount || amount <= 0n || !connectedAddress) {
      setTransaction({ status: "failed", title: "Enter a valid unshield amount" });
      return;
    }
    await submitActions(
      [{ type: "withdraw", token: STRK_TOKEN_ADDRESS, amount: num.toHex(amount), recipient: connectedAddress }],
      `unshield ${formatStrkAmount(amount)} STRK`,
    );
  }

  function createRequest() {
    setPolicyMessage("");
    if (!draftVerdict.allowed || !draftVerdict.normalizedRecipient || !draftVerdict.amount) {
      setPolicyMessage(draftVerdict.reasons.join(" "));
      return;
    }
    setRequest({
      id: "session-request",
      recipient: draftVerdict.normalizedRecipient,
      amount: draftVerdict.amount,
      purpose: purpose.trim(),
      status: "awaiting_review",
    });
  }

  function approveRequest() {
    if (request?.status !== "awaiting_review") return;
    setRequest({ ...request, status: "approved" });
  }

  async function executeRequest() {
    if (!request || request.status !== "approved") return;
    setRequest({ ...request, status: "submitting" });
    const result = await submitActions(
      [{ type: "transfer", token: STRK_TOKEN_ADDRESS, amount: num.toHex(request.amount), recipient: request.recipient }],
      `private disbursement of ${formatStrkAmount(request.amount)} STRK`,
    );
    if (result.status === "confirmed") {
      setCommittedAmount((current) => current + request.amount);
      setRequest({ ...request, status: "confirmed", transactionHash: result.txHash });
    } else if (result.status === "failed") {
      setRequest({ ...request, status: "failed" });
    }
  }

  function resetRequest() {
    setRequest(null);
    setPolicyMessage("");
  }

  const renderTransaction = () => {
    if (transaction.status === "idle") return null;
    const tone = transaction.status === "failed" ? styles.receiptError : transaction.status === "confirmed" ? styles.receiptOk : styles.receiptPending;
    return (
      <div className={`${styles.receipt} ${tone}`} role="status" aria-live="polite">
        <div className={styles.receiptHead}>
          <span className={styles.receiptMark}>{transaction.status === "confirmed" ? "✓" : transaction.status === "failed" ? "!" : "⋯"}</span>
          <span>{transaction.title}</span>
        </div>
        {transaction.txHash ? (
          <a className={styles.receiptLink} href={`${EXPLORER}${transaction.txHash}`} target="_blank" rel="noreferrer">
            {shortHash(transaction.txHash)} <span aria-hidden="true">↗</span>
          </a>
        ) : null}
        {transaction.note ? <p className={styles.receiptNote}>{transaction.note}</p> : null}
      </div>
    );
  };

  return (
    <main className={styles.page}>
      <div className={styles.ambientGlow} aria-hidden="true" />
      <div className={styles.grain} aria-hidden="true" />
      <div className={styles.shell}>
        <header className={styles.nav}>
          <a className={styles.brand} href="/" aria-label="VeilOps home">
            <span className={styles.brandMark}><span /></span>
            <span>VEIL<span className={styles.brandSlash}>/</span>OPS</span>
          </a>
          <div className={styles.navMeta}>
            <span className={styles.networkPill}><span className={styles.liveDot} /> Sepolia sandbox</span>
            <SelectWallet variant="nav" />
          </div>
        </header>

        <section className={styles.hero}>
          <div className={styles.heroCopy}>
            <p className={styles.eyebrow}>Private treasury control plane · 01</p>
            <h1>Move capital quietly.<br /><em>Keep the rules visible.</em></h1>
            <p className={styles.heroLead}>VeilOps turns a private STRK20 rail into a calm operating ritual: fund a reserve, check the policy, and release a grant only after a second set of eyes.</p>
          </div>
          <div className={styles.heroSignal} aria-label="Privacy boundary summary">
            <div className={styles.signalOrbit}><span className={styles.signalCore} /><span className={styles.signalRing} /></div>
            <div><span className={styles.signalLabel}>Privacy boundary</span><strong>Wallet-held</strong><p>Keys, notes, and proofs never enter VeilOps.</p></div>
          </div>
        </section>

        <section className={styles.workbench} aria-label="VeilOps treasury workspace">
          <aside className={styles.rail}>
            <p className={styles.eyebrow}>Operating sequence</p>
            <ol className={styles.steps}>
              <li className={isConnected ? styles.stepDone : styles.stepActive}><span>01</span><div><strong>Connect</strong><small>Private wallet</small></div></li>
              <li className={request ? styles.stepActive : ""}><span>02</span><div><strong>Review</strong><small>Policy gate</small></div></li>
              <li className={request?.status === "confirmed" ? styles.stepDone : ""}><span>03</span><div><strong>Release</strong><small>Private transfer</small></div></li>
            </ol>
            <div className={styles.railNote}><span className={styles.noteDot} /> <span>Demo workflow<br /><b>Not on-chain enforcement</b></span></div>
          </aside>

          <div className={styles.stage}>
            {!walletReady ? (
              <div className={styles.connectStage}>
                <div className={styles.stageNumber}>01 / 03</div>
                <span className={styles.eyebrow}>Ready when you are</span>
                <h2>Start with a wallet<br /><em>that knows privacy.</em></h2>
                <p>VeilOps uses the STRK20 Wallet API through your wallet. The app never sees a viewing key, note, or proof.</p>
                <SelectWallet variant="hero" />
                <div className={styles.supportLine}><span className={styles.supportDot} /> Requires Wallet API 0.10.3+ · Ready recommended</div>
              </div>
            ) : (
              <>
                <div className={styles.stageHeader}>
                  <div><span className={styles.eyebrow}>Treasury workspace</span><h2>Reserve, <em>ready.</em></h2></div>
                  <div className={styles.walletStamp}><span className={styles.liveDot} /> {shortAddress}<small>Sepolia · API {walletApiVersions[0] ?? "0.10.3"}</small></div>
                </div>

                <section className={styles.balanceShell}>
                  <div className={styles.balanceCore}>
                    <div><span className={styles.fieldLabel}>Shielded STRK balance</span><div className={styles.balanceValue}>{privateBalance === null ? "—" : formatStrkAmount(privateBalance)} <span>STRK</span></div></div>
                    <button className={styles.secondaryButton} onClick={refreshPrivateBalance} disabled={balanceStatus === "loading"}>{balanceStatus === "loading" ? "Reading…" : "Refresh balance"}<span className={styles.buttonIcon}>↗</span></button>
                  </div>
                  <div className={styles.balanceMeta}><span>Inside the pool · wallet consent required</span><span>{balanceStatus === "ready" ? "Updated this session" : "No data stored by VeilOps"}</span></div>
                  {balanceMessage ? <p className={styles.inlineMessage} role="status">{balanceMessage}</p> : null}
                </section>

                <section className={styles.fundingRow}>
                  <div><span className={styles.eyebrow}>01 · Fund reserve</span><h3>Shield public STRK into the pool.</h3><p>The public deposit amount and timing remain visible onchain. Your later private transfer does not expose its recipient or amount.</p></div>
                  <div className={styles.inlineForm}><label htmlFor="fund-amount">Amount <span>STRK</span></label><div className={styles.inputLine}><input id="fund-amount" inputMode="decimal" value={fundAmount} onChange={(event) => setFundAmount(event.target.value)} /><button className={styles.primaryButton} onClick={fundTreasury}>Fund reserve <span className={styles.buttonIcon}>↗</span></button></div><small>Wallet may ask for approval, then deposit.</small></div>
                </section>

                {!request ? (
                  <section className={styles.requestShell}>
                    <div className={styles.requestHeading}><div><span className={styles.eyebrow}>02 · Create request</span><h3>Prepare a private disbursement.</h3></div><div className={styles.policyBadge}><span className={styles.badgeCheck}>✓</span> Within policy: {formatStrkAmount(remainingBudget)} STRK left</div></div>
                    <div className={styles.formGrid}>
                      <label className={styles.field}><span>Recipient address</span><input value={recipient} onChange={(event) => setRecipient(event.target.value)} placeholder="0x…" spellCheck={false} autoComplete="off" /></label>
                      <label className={styles.field}><span>Amount <i>STRK</i></span><input value={requestAmount} onChange={(event) => setRequestAmount(event.target.value)} inputMode="decimal" /></label>
                      <label className={`${styles.field} ${styles.fieldWide}`}><span>Purpose</span><input value={purpose} onChange={(event) => setPurpose(event.target.value)} maxLength={120} /></label>
                    </div>
                    <div className={styles.policyPreview}><span className={draftVerdict.allowed ? styles.verdictGood : styles.verdictWarn}>{draftVerdict.allowed ? "Policy check passed" : "Policy check needs attention"}</span><span>Per request ≤ {formatStrkAmount(DEMO_POLICY.perRequestCap)} STRK</span><span>Period cap {formatStrkAmount(DEMO_POLICY.periodCap)} STRK</span></div>
                    {policyMessage ? <p className={styles.formError} role="alert">{policyMessage}</p> : null}
                    <button className={styles.primaryButton} onClick={createRequest} disabled={!draftVerdict.allowed}>Send to second operator <span className={styles.buttonIcon}>↗</span></button>
                  </section>
                ) : (
                  <section className={styles.requestShell}>
                    <div className={styles.requestHeading}><div><span className={styles.eyebrow}>02 · Review request</span><h3>{policyStatusCopy(request.status)}</h3></div><button className={styles.textButton} onClick={resetRequest}>New request <span aria-hidden="true">↗</span></button></div>
                    <div className={styles.requestSummary}><div><span className={styles.fieldLabel}>Private disbursement</span><strong>{formatStrkAmount(request.amount)} <small>STRK</small></strong></div><div><span className={styles.fieldLabel}>Recipient</span><code>{request.recipient.slice(0, 11)}…{request.recipient.slice(-7)}</code></div><div><span className={styles.fieldLabel}>Purpose</span><span>{request.purpose}</span></div></div>
                    <div className={styles.reviewBar}><span className={request.status === "approved" || request.status === "submitting" || request.status === "confirmed" ? styles.verdictGood : styles.verdictWarn}>{request.status === "awaiting_review" ? "Awaiting review" : request.status === "approved" ? "Approved" : request.status === "confirmed" ? "Released privately" : policyStatusCopy(request.status)}</span><span className={styles.reviewCopy}>Second operator simulation · session only</span>{request.status === "awaiting_review" ? <button className={styles.primaryButton} onClick={approveRequest}>Approve request <span className={styles.buttonIcon}>↗</span></button> : null}{request.status === "approved" ? <button className={styles.primaryButton} onClick={executeRequest}>Sign private release <span className={styles.buttonIcon}>↗</span></button> : null}</div>
                    {request.status === "confirmed" ? <p className={styles.successLine}><span>✓</span> Private transfer confirmed. The transaction hash is available below; this session keeps no request history.</p> : null}
                    {request.status === "failed" ? <p className={styles.formError} role="alert">The wallet action failed. You can start a new request without exposing the recipient to VeilOps.</p> : null}
                  </section>
                )}

                {renderTransaction()}

                <section className={styles.exitShell}>
                  <div><span className={styles.eyebrow}>Optional public exit</span><h3>Unshield back to your wallet.</h3><p>Use only when transparency is the right choice. This public withdrawal is separate from the private grant flow.</p></div>
                  <div className={styles.inlineForm}><label htmlFor="unshield-amount">Amount <span>STRK</span></label><div className={styles.inputLine}><input id="unshield-amount" inputMode="decimal" value={unshieldAmount} onChange={(event) => setUnshieldAmount(event.target.value)} /><button className={styles.secondaryButton} onClick={unshieldTreasury}>Unshield <span className={styles.buttonIcon}>↗</span></button></div></div>
                </section>
              </>
            )}
          </div>
        </section>

        <footer className={styles.footer}><span>VEIL/OPS · private operations, visible intent</span><span><b>Private inside pool:</b> recipient · transfer amount · spent notes &nbsp; <b>Public:</b> deposits · withdrawals · timing</span></footer>
      </div>
    </main>
  );
}
