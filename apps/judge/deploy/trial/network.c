// Tries to open a connection to a public address; prints "blocked" if it can't.
#include <arpa/inet.h>
#include <stdio.h>
#include <sys/socket.h>
#include <unistd.h>

int main(void) {
  int fd = socket(AF_INET, SOCK_STREAM, 0);
  if (fd < 0) {
    puts("blocked");
    return 0;
  }
  struct sockaddr_in addr = {.sin_family = AF_INET, .sin_port = htons(53)};
  inet_pton(AF_INET, "1.1.1.1", &addr.sin_addr);
  puts(connect(fd, (struct sockaddr *)&addr, sizeof addr) == 0 ? "connected" : "blocked");
  close(fd);
  return 0;
}
