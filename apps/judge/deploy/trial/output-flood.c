// Prints 4 MB: must be stopped by the 1 MB output limit.
#include <stdio.h>
#include <string.h>

int main(void) {
  char line[1024];
  memset(line, 'x', sizeof line - 1);
  line[sizeof line - 1] = '\0';
  for (int i = 0; i < 4096; i++) puts(line);
  return 0;
}
