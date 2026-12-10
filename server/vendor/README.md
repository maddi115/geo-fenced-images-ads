# vendor/ — outside code, not edited here

| File | What | From |
|---|---|---|
| monocypher.c .h | Ed25519 signature checks and signing (with the optional SHA-512 files) | github.com/LoupVaillant/Monocypher, git cb85237 (Nov 2026), licence in MONOCYPHER-LICENCE.md |
| monocypher-ed25519.c .h | the standard Ed25519 (SHA-512), the same one browsers use | same |

SQLite and zlib come from Ubuntu packages instead (`sudo apt install libsqlite3-dev zlib1g-dev`),
so the repo doesn't carry SQLite's 9 MB source.
