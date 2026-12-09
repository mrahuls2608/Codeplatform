#include <iostream>
#include <string>

int main() {
  std::string name;
  if (!(std::cin >> name)) return 1;
  std::cout << "hello " << name << '\n';
}
