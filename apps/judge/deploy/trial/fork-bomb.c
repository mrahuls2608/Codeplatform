// Tries to start 1000 processes and prints how many it managed.
#include <stdio.h>
#include <sys/wait.h>
#include <unistd.h>

int main(void) {
  int started = 0;
  for (int i = 0; i < 1000; i++) {
    pid_t pid = fork();
    if (pid == 0) {
      sleep(5);
      _exit(0);
    }
    if (pid > 0) started++;
  }
  printf("started %d\n", started);
  return 0;
}
