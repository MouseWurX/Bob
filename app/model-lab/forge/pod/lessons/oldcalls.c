/* oldcalls: run a command without the file calls that proot 5.1 (the one Ubuntu packages) does not know (Dec 23 2026).
   proot turns paths inside a box into paths on the machine, call by call. A call it does not know goes to the machine's own
   folders instead: Node could not find its own files, and a program could look outside its box. "Not implemented" makes
   every program fall back to the older call, which proot does turn.
   The heap goes too. proot turns brk into an mremap without flags, and that can say the heap grew when the memory is not
   there: programs that need more than 16 MB of heap (rustc, swift, PHP) crashed in malloc in the Dec 23 pilot. Refusing
   that one form of mremap means "not grown", and malloc takes its memory from mmap instead. Usage: oldcalls CMD [ARGS...] */
#include <errno.h>
#include <stddef.h>
#include <stdio.h>
#include <linux/filter.h>
#include <linux/seccomp.h>
#include <sys/prctl.h>
#include <unistd.h>
#define NO(nr) BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, (nr), 0, 1), BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_ERRNO | ENOSYS)
int main(int argc, char **argv) {
  if (argc < 2) { fprintf(stderr, "usage: oldcalls CMD [ARGS...]\n"); return 2; }
  struct sock_filter f[] = {
    BPF_STMT(BPF_LD | BPF_W | BPF_ABS, offsetof(struct seccomp_data, nr)),
    NO(322),            /* execveat */
    NO(332),            /* statx */
    NO(428), NO(437),   /* open_tree, openat2 */
    NO(439), NO(452),   /* faccessat2, fchmodat2 */
    BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, 25, 0, 5),   /* mremap: */
    BPF_STMT(BPF_LD | BPF_W | BPF_ABS, offsetof(struct seccomp_data, args[3])),
    BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, 0, 0, 3),    /* without flags, which is proot's own */
    BPF_STMT(BPF_LD | BPF_W | BPF_ABS, offsetof(struct seccomp_data, args[2])),
    BPF_JUMP(BPF_JMP | BPF_JGE | BPF_K, 8 << 20, 0, 1),   /* to 8 MB or more */
    BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_ERRNO | ENOMEM),
    BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_ALLOW),
  };
  struct sock_fprog p = { (unsigned short)(sizeof f / sizeof f[0]), f };
  if (prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) || prctl(PR_SET_SECCOMP, SECCOMP_MODE_FILTER, &p)) { perror("oldcalls"); return 1; }
  execvp(argv[1], argv + 1);
  perror("oldcalls: exec"); return 127;
}
