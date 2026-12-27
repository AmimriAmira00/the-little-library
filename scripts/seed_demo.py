#!/usr/bin/env python3
"""Reset Bookreel's demo data (shelf, diary, lists).

Usage:  python3 scripts/seed_demo.py
Writes data/store.json. Book ids are FNV-1a hashes of the file path inside the
library folder, exactly like the Rust scanner computes them, so the seeded
entries attach to the right spines. Delete data/store.json instead if you want
to start with a completely empty shelf.
"""
import json, os, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "store.json")


def fnv(s: str) -> int:
    h = 0xCBF29CE484222325
    for b in s.encode():
        h ^= b
        h = (h * 0x100000001B3) & 0xFFFFFFFFFFFFFFFF
    return h


F = "Mary Shelley - Frankenstein.md"
M = "Herman Melville - Moby-Dick.md"
P = "Jane Austen - Pride and Prejudice.md"
D = "Bram Stoker - Dracula.md"
O = "Oscar Wilde - The Picture of Dorian Gray.md"
T = "H. G. Wells - The Time Machine.md"
N = "Fyodor Dostoevsky - Notes from Underground.md"

META = {
    F: ("Frankenstein; or, The Modern Prometheus", "Mary Shelley"),
    M: ("Moby-Dick; or, The Whale", "Herman Melville"),
    P: ("Pride and Prejudice", "Jane Austen"),
    D: ("Dracula", "Bram Stoker"),
    O: ("The Picture of Dorian Gray", "Oscar Wilde"),
    T: ("The Time Machine", "H. G. Wells"),
    N: ("Notes from Underground", "Fyodor Dostoevsky"),
}
ids = {k: "f%x" % fnv(k) for k in META}
now = int(time.time() * 1000)
day = 86_400_000


def entry(path, rating, review, read_on, liked, reread, days_ago):
    title, author = META[path]
    return {
        "id": "e%x" % (now - days_ago * day),
        "bookId": ids[path],
        "title": title,
        "author": author,
        "rating": rating,
        "review": review,
        "liked": liked,
        "reread": reread,
        "readOn": read_on,
        "createdAt": now - days_ago * day,
    }


store = {
    "profile": {"name": "reader", "bio": "Collecting spines, not dust.", "joined": now - 40 * day},
    "shelf": {
        ids[F]: {"status": "read", "liked": True, "rating": 9},
        ids[M]: {"status": "read", "liked": True, "rating": 10},
        ids[T]: {"status": "read", "liked": False, "rating": 7},
        ids[D]: {"status": "tbr", "liked": False, "rating": 0},
        ids[O]: {"status": "tbr", "liked": False, "rating": 0},
        ids[N]: {"status": "reading", "liked": False, "rating": 0},
    },
    "diary": [
        entry(F, 9, "The creature's chapters are the best thing in nineteenth-century fiction: it teaches itself to read, it argues with its maker, and nobody in the book lets it finish a sentence in person.", "2026-12-18", True, False, 8),
        entry(M, 10, "Read it as a comedy and it opens up completely — Ahab is a monomaniac, but Ishmael is a man who cannot stop telling you about rope.", "2026-11-02", True, True, 54),
        entry(T, 7, "Short, mean, and it ends with the sun going out. The Morlocks are the least frightening thing in it.", "2026-10-11", False, False, 76),
    ],
    "lists": [
        {"id": "l%x" % (now - 20 * day), "name": "Books that broke me", "description": "Reread at your own risk.",
         "bookIds": [ids[F], ids[M]], "createdAt": now - 20 * day},
        {"id": "l%x" % (now - 3 * day), "name": "Winter reading", "description": "Long, cold, slow.",
         "bookIds": [ids[D], ids[T], ids[O]], "createdAt": now - 3 * day},
    ],
}

os.makedirs(os.path.dirname(OUT), exist_ok=True)
with open(OUT, "w") as fh:
    json.dump(store, fh, indent=2, ensure_ascii=False)
print(f"seeded {OUT}: {len(store['shelf'])} shelf entries, {len(store['diary'])} diary entries, {len(store['lists'])} lists")
