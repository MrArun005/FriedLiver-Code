// keep-key: hands FriedLiver's saved key (Electron's "Safe Storage" item) from the installed build to the one that
// replaces it. macOS binds the item to the exact build that made it where there is no Apple team, so each new build
// asked for the keychain password, and "Always Allow" lasted until the next one.
// The idea is CPM-DIVE's (KeychainHandoff, Apache-2.0); none of its code is here.
//
// Loaded by each build into its own program, run as Node (keep-key.sh), so that macOS sees that build asking:
//   the new one    starts the old one, gets the key through a pipe, has the old item removed, and saves its own
//   the old one    (KEEP_KEY_GIVE=1) gives the key, and puts it back unless it hears that the new one reads it
// The key is never shown, logged or written to a file, and no window is ever opened: what is not allowed fails.
#include <Security/Security.h>
#include <signal.h>
#include <spawn.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/wait.h>
#include <unistd.h>
#pragma clang diagnostic ignored "-Wdeprecated-declarations"

extern char **environ;
enum { MAX = 1024 };
static SecKeychainRef chain; // NULL: the person's own
static const char *service = "FriedLiver Safe Storage", *account = "FriedLiver Key";

static OSStatus readKey(char *key, UInt32 *length, SecKeychainItemRef *item) {
	void *data = NULL;
	UInt32 n = 0;
	OSStatus s = SecKeychainFindGenericPassword(chain, (UInt32)strlen(service), service, (UInt32)strlen(account), account, &n, &data, item);
	if (s) return s;
	if (n && n <= MAX) memcpy(key, data, *length = n); else s = errSecDataTooLarge;
	memset_s(data, n, 0, n);
	SecKeychainItemFreeContent(NULL, data);
	return s;
}
static OSStatus saveKey(const char *key, UInt32 length) {
	return SecKeychainAddGenericPassword(chain, (UInt32)strlen(service), service, (UInt32)strlen(account), account, length, key, NULL);
}
static int whole(int fd, void *to, size_t n) {
	for (size_t got = 0; got < n;) {
		ssize_t r = read(fd, (char *)to + got, n - got);
		if (r <= 0) return 0;
		got += (size_t)r;
	}
	return 1;
}
static void end(int code, const char *say) {
	fprintf(stderr, "%s\n", say);
	_exit(code);
}

// The old build. Talks on 3 (out) and 4 (in).
static void give(void) {
	char key[MAX], word = 0;
	UInt32 n = 0;
	SecKeychainItemRef item = NULL;
	OSStatus s = readKey(key, &n, &item);
	if (s) n = 0;
	if (write(3, &n, sizeof n) != sizeof n || !n || write(3, key, n) != n) _exit(1);
	if (!whole(4, &word, 1) || word != 'd') _exit(1); // nothing was changed
	char gone = SecKeychainItemDelete(item) == errSecSuccess;
	if (write(3, &gone, 1) != 1 || !whole(4, &word, 1) || word != 'k') {
		// Also when the new one died: its pipe then ends.
		if (gone) saveKey(key, n);
	}
	memset_s(key, MAX, 0, MAX);
	_exit(0);
}

__attribute__((constructor)) static void go(void) {
	const char *v;
	signal(SIGPIPE, SIG_IGN);
	SecKeychainSetUserInteractionAllowed(false);
	if ((v = getenv("KEEP_KEY_CHAIN")) && SecKeychainOpen(v, &chain)) end(1, "no such keychain"); // for its test
	if (getenv("KEEP_KEY_GIVE")) give();

	char key[MAX], again[MAX], *old = getenv("KEEP_KEY_OLD"), *load = getenv("KEEP_KEY_LOAD");
	UInt32 n = 0, m = 0;
	OSStatus s = readKey(again, &m, NULL);
	if (!s) end(0, "The new build reads the saved key already.");
	if (s == errSecItemNotFound) end(0, "There is no saved key yet.");
	if (!old || !load) end(2, "usage: keep-key.sh <old app> <new app>");

	int from[2], to[2];
	if (pipe(from) || pipe(to)) end(1, "The saved key was not moved: no pipe.");
	posix_spawn_file_actions_t files;
	posix_spawn_file_actions_init(&files);
	// Through numbers that none of the four has, as one of them may be 3 or 4.
	posix_spawn_file_actions_adddup2(&files, from[1], 103);
	posix_spawn_file_actions_adddup2(&files, to[0], 104);
	for (int i = 0; i < 2; i++) {
		posix_spawn_file_actions_addclose(&files, from[i]);
		posix_spawn_file_actions_addclose(&files, to[i]);
	}
	posix_spawn_file_actions_adddup2(&files, 103, 3);
	posix_spawn_file_actions_adddup2(&files, 104, 4);
	posix_spawn_file_actions_addclose(&files, 103);
	posix_spawn_file_actions_addclose(&files, 104);
	setenv("KEEP_KEY_GIVE", "1", 1);
	char *args[] = {old, "-e", load, NULL};
	pid_t child;
	if (posix_spawn(&child, old, &files, NULL, args, environ)) end(1, "The saved key was not moved: the old build did not start.");
	close(from[1]);
	close(to[0]);
	alarm(20); // never holds up an install; the old one then puts the key back
	if (!whole(from[0], &n, sizeof n) || !n || n > MAX || !whole(from[0], key, n)) end(1, "The saved key was not moved: the old build may not read it. Nothing was changed.");
	char gone = 0;
	if (write(to[1], "d", 1) != 1 || !whole(from[0], &gone, 1) || !gone) end(1, "The saved key was not moved: the old build may not remove it. Nothing was changed.");
	int held = !saveKey(key, n) && !readKey(again, &m, NULL) && m == n && !memcmp(key, again, n);
	memset_s(key, MAX, 0, MAX);
	memset_s(again, MAX, 0, MAX);
	if (held && write(to[1], "k", 1) != 1) held = 1; // the old one is gone, and ours is saved
	close(to[1]);
	waitpid(child, NULL, 0);
	end(held ? 0 : 1, held ? "The saved key now belongs to the new build." : "The saved key was not moved; the old build put it back.");
}
