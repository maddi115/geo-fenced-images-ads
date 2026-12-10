// work.h - the anti-spam puzzle, same as the app (src/shared/work/work.ts):
// SHA-256("gfmap-work-1:<id>:<nonce>") must start with WORK_BITS zero bits.
#pragma once
#include <stdint.h>

int work_ok(const char *id, int64_t nonce, int bits);
