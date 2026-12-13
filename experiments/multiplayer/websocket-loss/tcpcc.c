/*
 * A preload shim: gives every TCP socket a process opens the congestion control named in WSL_TCP_CC.
 *
 * Node has no setsockopt for TCP_CONGESTION, and the machine's default (bbr here) can only be changed
 * for the whole machine: a network namespace other than the first may not make cubic its default
 * while cubic is not in net.ipv4.tcp_allowed_congestion_control. A socket of root's may ask for it
 * itself, so this asks on the process's behalf and nothing outside the process changes.
 * A listening socket hands its choice to the sockets it accepts.
 *
 *   gcc -shared -fPIC -O2 -o tcpcc.so tcpcc.c -ldl
 *   LD_PRELOAD=./tcpcc.so WSL_TCP_CC=cubic node server.mjs
 *
 * It prints one line to stderr for each socket, with what the kernel says the socket now runs.
 */
#define _GNU_SOURCE
#include <dlfcn.h>
#include <netinet/in.h>
#include <netinet/tcp.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>

int socket(int domain, int type, int protocol) {
  static int (*real)(int, int, int);
  if (!real) real = (int (*)(int, int, int))dlsym(RTLD_NEXT, "socket");
  int fd = real(domain, type, protocol);
  const char *cc = getenv("WSL_TCP_CC");
  if (fd >= 0 && cc && *cc && (domain == AF_INET || domain == AF_INET6) && (type & 0xf) == SOCK_STREAM) {
    char now[16] = {0};
    socklen_t len = sizeof(now) - 1;
    int failed = setsockopt(fd, IPPROTO_TCP, TCP_CONGESTION, cc, strlen(cc));
    getsockopt(fd, IPPROTO_TCP, TCP_CONGESTION, now, &len);
    fprintf(stderr, "tcpcc: socket %d asked for %s, %s, runs %s\n", fd, cc, failed ? "refused" : "granted", now);
  }
  return fd;
}
