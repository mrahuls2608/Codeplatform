// Uses no CPU: must stop at the wall clock limit.
#include <unistd.h>

int main(void) {
  sleep(30);
  return 0;
}
