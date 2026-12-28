import { randomBytes } from "node:crypto";
import { writeFileSync, realpathSync } from "node:fs";
import { dirname, basename, join, relative, isAbsolute } from "node:path";
import { Keypair } from "@stellar/stellar-sdk";
const requested = process.argv[2];
const path = requested
  ? join(realpathSync(dirname(requested)), basename(requested))
  : "";
const withinRepo = path && relative(realpathSync(process.cwd()), path);
if (withinRepo && !withinRepo.startsWith("..") && !isAbsolute(withinRepo))
  throw new Error("Private key file must be outside project repository.");
if (!path)
  throw new Error(
    "Provide a private output path outside the Git working tree, e.g. $HOME/.conva-wallet.env",
  );
const funder = Keypair.random(),
  recipient = Keypair.random(),
  commitment = Keypair.random();
const lines = [
  `STELLAR_FUNDER=${funder.publicKey()}`,
  `STELLAR_RECIPIENT=${recipient.publicKey()}`,
  `STELLAR_COMMITMENT_PUBLIC_KEY=${commitment.publicKey()}`,
  `STELLAR_FUNDER_SECRET=${funder.secret()}`,
  `STELLAR_RECIPIENT_SECRET=${recipient.secret()}`,
  `STELLAR_COMMITMENT_SECRET=${commitment.secret()}`,
  `MPP_SECRET_KEY=${randomBytes(32).toString("hex")}`,
  `CONVA_OPERATOR_TOKEN=${randomBytes(32).toString("hex")}`,
];
writeFileSync(path, lines.join("\n") + "\n", { flag: "wx", mode: 0o600 });
console.log(
  JSON.stringify(
    {
      funder: funder.publicKey(),
      recipient: recipient.publicKey(),
      commitment: commitment.publicKey(),
      privateConfigCreated: true,
    },
    null,
    2,
  ),
);
