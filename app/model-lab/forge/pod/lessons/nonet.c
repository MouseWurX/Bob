/* nonet: run a command with no network (goal-jobs code check, Dec 21 2026). A seccomp filter, which needs no
   privileges and is inherited by every child process, makes socket() and socketpair() fail for every address family
   except AF_UNIX, blocks io_uring, and refuses x32 and non-x86_64 syscall entry. Usage: nonet CMD [ARGS...] */
#include <errno.h>
#include <stddef.h>
#include <stdio.h>
#include <linux/audit.h>
#include <linux/filter.h>
#include <linux/seccomp.h>
#include <sys/prctl.h>
#include <sys/socket.h>
#include <sys/syscall.h>
#include <unistd.h>
#define LD(off) BPF_STMT(BPF_LD | BPF_W | BPF_ABS, (off))
#define RET(v) BPF_STMT(BPF_RET | BPF_K, (v))
int main(int argc, char **argv) {
  if (argc < 2) { fprintf(stderr, "usage: nonet CMD [ARGS...]\n"); return 2; }
  struct sock_filter f[] = {
    LD(offsetof(struct seccomp_data, arch)),
    BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, AUDIT_ARCH_X86_64, 1, 0),
    RET(SECCOMP_RET_KILL_PROCESS),
    LD(offsetof(struct seccomp_data, nr)),
    BPF_JUMP(BPF_JMP | BPF_JGE | BPF_K, 0xfffffffe, 0, 1),       /* -1 and -2 are no call at all: how proot cancels one */
    RET(SECCOMP_RET_ALLOW),
    BPF_JUMP(BPF_JMP | BPF_JGE | BPF_K, 0x40000000, 0, 1),       /* x32 ABI */
    RET(SECCOMP_RET_KILL_PROCESS),
    BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, __NR_io_uring_setup, 0, 1),
    RET(SECCOMP_RET_ERRNO | ENOSYS),
    BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, __NR_socket, 1, 0),
    BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, __NR_socketpair, 0, 4),   /* not a socket call: to the final allow */
    LD(offsetof(struct seccomp_data, args[0])),                   /* low 32 bits of the family (little endian) */
    BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, AF_UNIX, 0, 1),
    RET(SECCOMP_RET_ALLOW),
    RET(SECCOMP_RET_ERRNO | EAFNOSUPPORT),
  };
  /* the last two lines: AF_UNIX -> allow; any other family -> EAFNOSUPPORT (what a kernel without networking says); any other syscall falls through to allow */
  struct sock_filter g[sizeof f / sizeof f[0] + 1];
  for (size_t i = 0; i < sizeof f / sizeof f[0]; i++) g[i] = f[i];
  g[sizeof f / sizeof f[0]] = (struct sock_filter)RET(SECCOMP_RET_ALLOW);
  struct sock_fprog p = { (unsigned short)(sizeof g / sizeof g[0]), g };
  if (prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0)) { perror("nonet: no_new_privs"); return 1; }
  if (prctl(PR_SET_SECCOMP, SECCOMP_MODE_FILTER, &p)) { perror("nonet: seccomp"); return 1; }
  execvp(argv[1], argv + 1);
  perror("nonet: exec"); return 127;
}
