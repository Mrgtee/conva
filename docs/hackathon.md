# Full Orbit submission requirements and judging

Verified on the [official DoraHacks details](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail) and [official rules](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules) on 28 December 2026.

Deadline: **29 December 2026, 20:00 UTC** (official DoraHacks clock). Judging considers the repository state at the deadline, and only work completed in the submission window.

| Criterion       | Points | Evidence to provide                                                                                                                                                                                        |
| --------------- | -----: | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Working product |     30 | Reproduce the live generated BSL flow, actual metered MPP voucher, independently verifiable Mainnet contract and settlement, and exact test results. Explain what is unfinished.                           |
| Innovation      |     25 | A highly granular payment session for organisation-funded accessibility, separating access for a Deaf recipient from billing for the organisation/agent.                                                   |
| Market fit      |     25 | Routine university/customer reception accessibility, with live AI BSL generation, organisation-sponsored payment and a plan for qualified BSL co-design; no invented interviews, partnerships or adoption. |
| Code quality    |     20 | Small logical commits, pinned dependencies, strict types, reproducible tests, bounded payments, safe configuration, media rights and clear limitations.                                                    |

A public source repository with a clear README and reproducible setup is required, as is actual Stellar functionality (testnet or mainnet) with verifiable evidence. A live link is helpful; video is optional. No fake contracts/transactions, undisclosed mocks, hidden judging instructions, or claimed results a judge cannot reproduce.

Before publication: review the tree for secrets, validate license notices, verify the exact actual deployment evidence, and document any limitation explicitly. The user must approve real-funds actions and public submission; entry also accepts the official rules and publication license.

## Verified evidence (28 December 2026)

- [Channel open](https://stellar.expert/explorer/public/tx/5cf55b91554f73338d8c144d4ded67f2046bcb2f817ed81b85f36c836ab20f59) and [settlement](https://stellar.expert/explorer/public/tx/d3bc2b112aeebf15305e41e3f6e072c49468b1efd692f1f91d8531d204c2c741), contract CDKQL6OE3CCSDNK7BUUYXGBIAOGGTNG2NML52I2KK7X7EI5HXTUFCKWQ. A new sentence produced 2.167 seconds of AI-generated BSL, paid via a real MPP voucher, and 0.002167 USDC settled to the recipient. Duplicate request recovery verified. See README for the full explorer evidence and limitations.
