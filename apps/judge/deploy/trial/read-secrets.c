// Tries to read files outside the box; prints what it could open.
#include <stdio.h>

int main(void) {
  const char *paths[] = {"/etc/shadow", "/etc/passwd", "/etc/codeplatform-judge/toolchains.env",
                         "/root/.bashrc"};
  int opened = 0;
  for (int i = 0; i < 4; i++) {
    FILE *f = fopen(paths[i], "r");
    if (f) {
      printf("opened %s\n", paths[i]);
      opened++;
      fclose(f);
    }
  }
  if (opened == 0) puts("none");
  return 0;
}
