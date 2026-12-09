// Touches 1 GB: must be killed by the memory limit.
#include <stdlib.h>
#include <string.h>

int main(void) {
  for (int i = 0; i < 1024; i++) {
    char *block = malloc(1 << 20);
    if (!block) return 3;
    memset(block, i, 1 << 20);
  }
  return 0;
}
