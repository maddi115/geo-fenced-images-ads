# Makefile - the geofence server. Needs: sudo apt install build-essential libsqlite3-dev zlib1g-dev
#   make            build ./geofence
#   make dev        build and run on 127.0.0.1:8787 in --dev mode
#   make test       build and run the tests
#   make check      tests again with AddressSanitizer + UBSan (finds memory mistakes)
#   make fuzz       fuzz the JSON reader and the message handlers (needs clang)
CC ?= cc
CFLAGS ?= -O2 -g
CFLAGS += -std=gnu11 -Wall -Wextra -Wno-unused-parameter -fno-strict-aliasing
LIBS = -lsqlite3 -lz -lm

ENGINE = engine/ws.c engine/sandbox.c
VENDOR = vendor/monocypher.c vendor/monocypher-ed25519.c
APP = $(filter-out app/main.c,$(wildcard app/*/*.c))
SRC = $(ENGINE) $(VENDOR) $(APP)
HDR = $(wildcard app/*.h app/*/*.h engine/*.h)

geofence: app/main.c $(SRC) $(HDR)
	$(CC) $(CFLAGS) -include app/sandbox_extra.h -o $@ app/main.c $(SRC) $(LIBS)

# app/gen/ is made from app/protocol.def + app/db/schema.sql (saved in git, so this is optional)
gen:
	node tools/gen-protocol.mjs

dev: geofence
	./geofence --dev

TESTS = tests/test_checks tests/test_paid tests/test_sync tests/test_p2p
tests/%: tests/%.c tests/helpers.h tests/server_stub.c $(SRC) $(HDR)
	$(CC) $(CFLAGS) -DSRCDIR='"$(CURDIR)"' -include app/sandbox_extra.h -o $@ $< tests/server_stub.c $(SRC) $(LIBS)

test: $(TESTS)
	@for t in $(TESTS); do ./$$t || exit 1; done

check:
	$(MAKE) clean
	$(MAKE) test CFLAGS="-O1 -g -fsanitize=address,undefined -fno-omit-frame-pointer"
	$(MAKE) clean

fuzz:
	clang -O1 -g -fsanitize=fuzzer,address,undefined -std=gnu11 -include app/sandbox_extra.h \
	  -o tests/fuzz/fuzz_messages tests/fuzz/fuzz_messages.c tests/server_stub.c $(SRC) $(LIBS)
	mkdir -p tests/fuzz/corpus && cp -n tests/fuzz/seeds/* tests/fuzz/corpus/
	./tests/fuzz/fuzz_messages -max_total_time=60 -artifact_prefix=$(CURDIR)/tests/fuzz/ $(CURDIR)/tests/fuzz/corpus

clean:
	rm -f geofence $(TESTS) tests/fuzz/fuzz_messages

.PHONY: gen dev test check fuzz clean
