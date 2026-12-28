import { writeFileSync, realpathSync } from "node:fs";
import { dirname, basename, join, relative, isAbsolute } from "node:path";
import { openAtomicStore } from "../src/stellar/store.ts";
const channel = process.env.STELLAR_CHANNEL_CONTRACT,
  filename = process.env.CONVA_DATA_DB;
if (!channel || !filename)
  throw new Error("Set STELLAR_CHANNEL_CONTRACT and CONVA_DATA_DB");
const db = openAtomicStore(filename);
try {
  type RecordState = {
    total: string;
    pending: unknown;
    accepted: Record<
      string,
      { amount: string; signature: string; receipt: string | null }
    >;
  };
  const record = (await db.store.get(
    `conva:state:${channel}`,
  )) as RecordState | null;
  const sdk = (await db.store.get(`stellar:channel:cumulative:${channel}`)) as {
    amount?: string;
  } | null;
  if (record?.pending || (sdk?.amount ?? "0") !== (record?.total ?? "0"))
    throw new Error(
      "Uncertain acceptance state. Stop and reconcile before issuing or closing a payment.",
    );
  const latest = Object.values(record?.accepted ?? {}).find(
    (v) => v.amount === record?.total,
  );
  if (latest && process.argv[2]) {
    const requested = process.argv[2];
    const path = join(realpathSync(dirname(requested)), basename(requested));
    const rel = relative(realpathSync(process.cwd()), path);
    if (!rel || (!rel.startsWith("..") && !isAbsolute(rel)))
      throw new Error("Settlement secrets must be exported outside repository");
    writeFileSync(
      path,
      `STELLAR_CLOSE_AMOUNT_UNITS=${latest.amount}\nSTELLAR_CLOSE_SIGNATURE=${latest.signature}\n`,
      { flag: "wx", mode: 0o600 },
    );
  }
  console.log(
    JSON.stringify(
      {
        channel,
        cumulativeUnits: record?.total ?? "0",
        acceptedCount: Object.keys(record?.accepted ?? {}).length,
        settlementCandidate: latest
          ? {
              amountUnits: latest.amount,
              privateExportCreated: !!process.argv[2],
            }
          : null,
      },
      null,
      2,
    ),
  );
} finally {
  db.close();
}
