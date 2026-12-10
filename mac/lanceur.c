// Lanceur natif de l'application (Mach-O universel arm64 + x86_64).
// Un exécutable natif évite que macOS (Apple Silicon) réclame Rosetta, ce qui arrive
// quand l'exécutable d'un .app est un simple script.
// Il exécute Contents/Resources/lanceur.sh avec /bin/bash en transmettant les arguments.
// Compilation (depuis n'importe quel système) : voir scripts/construire-mac.js (zig cc).
#include <mach-o/dyld.h>
#include <limits.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

int main(int argc, char *argv[]) {
  char chemin[PATH_MAX], reel[PATH_MAX], script[PATH_MAX];
  uint32_t taille = sizeof(chemin);
  if (_NSGetExecutablePath(chemin, &taille) != 0 || realpath(chemin, reel) == NULL) return 1;
  char *p = strrchr(reel, '/'); if (!p) return 1; *p = '\0';   /* .../Contents/MacOS */
  p = strrchr(reel, '/'); if (!p) return 1; *p = '\0';         /* .../Contents */
  if (snprintf(script, sizeof(script), "%s/Resources/lanceur.sh", reel) >= (int)sizeof(script)) return 1;

  char *args[64]; int n = 0;
  args[n++] = "/bin/bash";
  args[n++] = script;
  for (int i = 1; i < argc && n < 63; i++)
    if (strncmp(argv[i], "-psn_", 5) != 0) args[n++] = argv[i];   /* argument ajouté par le Finder (anciens macOS) */
  args[n] = NULL;
  execv("/bin/bash", args);
  perror("execv");
  return 127;
}
