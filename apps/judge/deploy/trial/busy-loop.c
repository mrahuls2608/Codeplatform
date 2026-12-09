// Spins forever: must stop at the CPU time limit.
int main(void) {
  volatile unsigned long n = 0;
  for (;;) n++;
}
