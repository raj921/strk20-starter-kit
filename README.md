# VeilOps

VeilOps is a private treasury control plane for Starknet. It turns a STRK20 wallet rail into a simple operating ritual: fund a reserve, check a sample policy, simulate a second-operator review, and release a private disbursement.

The MVP runs on Starknet Sepolia and uses the Privacy Wallet API through `WalletAccountV6`. The wallet holds viewing keys, notes, and proofs; the dapp never receives them. The second-operator step is an honest browser-only demo workflow, not on-chain multisig enforcement.

## Run locally

Requirements: Node 24+ and Yarn 1.

```sh
yarn install
cp .env.example .env.local
yarn dev
```

Create a free Starknet Sepolia RPC endpoint in [Alchemy](https://www.alchemy.com/) and set its complete HTTPS URL as `STARKNET_SEPOLIA_RPC_URL` in `.env.local`. The key stays server-side behind `POST /api/starknet-rpc`; it is never prefixed with `NEXT_PUBLIC_` and must never be committed.

Use the [Ready](https://www.ready.co/) extension on Sepolia to test private actions. VeilOps rejects Mainnet and wallets that do not advertise Wallet API 0.10.3 or newer.

## What is private and what is visible

Inside the STRK20 pool, the private transfer recipient, transfer amount, token, and spent notes stay confidential. Public observers can still see the deposit and withdrawal legs, the fact that an address interacted with the pool, and the timing of those interactions. The UI labels these boundaries directly and does not claim absolute anonymity.

The funding deposit is intentionally its own step. Bundling it with a transfer would make the public deposit easier to correlate with the later private action.

## Validation

```sh
yarn check:policy
npx tsc --noEmit
yarn build
```

`yarn check:policy` is a small native Node/TypeScript check covering address validation, decimal parsing, request caps, and period-cap boundaries. A real wallet run still requires a funded Sepolia account and manual confirmation in Ready.

## Deployment

Deploy the repository to [Vercel](https://vercel.com/new), then add `STARKNET_SEPOLIA_RPC_URL` as a server-side environment variable for Preview and Production. The same-origin RPC route keeps the upstream Alchemy URL out of the browser bundle.

## Later Mainnet submission checklist

Mainnet is deliberately disabled in this MVP. Before enabling a later sprint demo:

- explicitly review the current STRK20 Wallet API and fee behavior;
- make three successful Mainnet transactions that touch the canonical pool;
- verify each hash independently, then add only those hashes to `strk20.json`;
- add a public three-minute demo video and the deployed demo URL if discovery does not already find it;
- add a contract address only if a reviewed contract is actually deployed.

No viewing keys, private keys, notes, proofs, or RPC secrets belong in this repository.

## References

- [STRK20 by example](https://strk20-by-example.org/what-is-strk20)
- [Wallet API overview](https://strk20-by-example.org/starknet-wallet-api/overview)
- [WalletAccountV6 wiring](https://strk20-by-example.org/starknet-wallet-api/starknet-js)
- [STRK20 starter kit](https://github.com/Akashneelesh/strk20-starter-kit)
