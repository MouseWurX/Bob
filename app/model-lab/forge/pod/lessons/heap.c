/* heap: does a program in a box get the memory it asks for? (Dec 23 2026) It needs far more than the 16 MB where proot's
   heap broke, and writes to all of it. Prints "heap ok" */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
int main(void) {
  char *b = sbrk(0); void *r = sbrk(17 << 20);
  if (r != (void *)-1) memset(b, 1, 17 << 20);   /* said to have grown: then it must be there */
  for (int i = 0; i < 400; i++) { char *p = malloc(100000); if (!p) { puts("no memory"); return 1; } memset(p, 1, 100000); }
  puts("heap ok"); return 0;
}
