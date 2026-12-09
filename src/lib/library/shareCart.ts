"use client";

/* The share cart: documents a rep collects across tackle boxes to send as one
 * link, one email, or one zip. Kept in localStorage so it survives moving
 * between tackle boxes and reloading; every mounted cart stays in step through
 * a window event (same tab) and the storage event (other tabs). */

import { useCallback, useEffect, useState } from "react";

export type CartItem = {
  path: string;
  /** Readable name, no extension — what the file is called when it is sent. */
  name: string;
  /** Tackle box it came from, for grouping and the default package name. */
  product: string;
};

const KEY = "anchor.shareCart.v1";
const TITLE_KEY = "anchor.shareCart.title";
const EVENT = "anchor-share-cart";

function read(): CartItem[] {
  if (typeof window === "undefined") return [];
  try {
    const v = JSON.parse(window.localStorage.getItem(KEY) || "[]");
    return Array.isArray(v) ? v.filter((x) => x && typeof x.path === "string") : [];
  } catch {
    return [];
  }
}

function write(items: CartItem[]) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(items));
  } catch {
    /* private mode / full — the cart just won't persist */
  }
  window.dispatchEvent(new Event(EVENT));
}

export function readCartTitle(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(TITLE_KEY) || "";
  } catch {
    return "";
  }
}

export function writeCartTitle(title: string) {
  try {
    window.localStorage.setItem(TITLE_KEY, title);
  } catch {
    /* ignore */
  }
}

export function useShareCart() {
  const [items, setItems] = useState<CartItem[]>([]);

  useEffect(() => {
    const sync = () => setItems(read());
    sync();
    window.addEventListener(EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const add = useCallback((item: CartItem) => {
    const cur = read();
    if (cur.some((x) => x.path === item.path)) return;
    write([...cur, item]);
  }, []);

  const remove = useCallback((path: string) => {
    write(read().filter((x) => x.path !== path));
  }, []);

  const clear = useCallback(() => {
    write([]);
    writeCartTitle("");
  }, []);

  const has = useCallback((path: string) => items.some((x) => x.path === path), [items]);

  return { items, add, remove, clear, has };
}

/** A sensible package name: the one tackle box, or a general one. */
export function defaultPackageTitle(items: { product: string }[]): string {
  const products = Array.from(new Set(items.map((i) => i.product).filter(Boolean)));
  if (products.length === 1) return `${products[0]} Documents`;
  if (products.length === 2) return `${products[0]} & ${products[1]} Documents`;
  return "Anchor Products Documents";
}
