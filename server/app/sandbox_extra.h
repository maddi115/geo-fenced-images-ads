// sandbox_extra.h - the system calls SQLite needs on top of freak-kit's list
// (engine/sandbox.c includes this through FK_SANDBOX_EXTRA; see engine/FREAK_KIT_VERSION).
#pragma once
#define FK_SANDBOX_EXTRA                                                                            \
    ALLOW(SYS_fcntl), ALLOW(SYS_pwrite64), ALLOW(SYS_fsync), ALLOW(SYS_fdatasync), ALLOW(SYS_ftruncate), \
    ALLOW(SYS_fchmod), ALLOW(SYS_fchown), ALLOW(SYS_getcwd), ALLOW(SYS_readlink), ALLOW(SYS_geteuid),    \
    ALLOW(SYS_access), ALLOW(SYS_faccessat), ALLOW(SYS_faccessat2), ALLOW(SYS_readlinkat), ALLOW(SYS_mkdirat), \
    ALLOW(SYS_getdents64), ALLOW(SYS_flock),
