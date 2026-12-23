"use client";

import { useEffect, useId, useRef, useState } from "react";
import { fold } from "@/lib/search";

/**
 * A single choice from a list, in the look of the site (.dropdown in app/globals.css).
 * The focus stays on the button; arrows, Home, End, Enter, Escape and typing the
 * first letters work as in a native select.
 * options: [{ slug, label, count }]; marked: the button shows that a filter is on.
 */
export default function Dropdown({ label, options, value, onChange, marked = false, className = "" }) {
  const id = useId();
  const rootRef = useRef(null);
  const buttonRef = useRef(null);
  const listRef = useRef(null);
  const typed = useRef({ text: "", at: 0 });
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const chosen = Math.max(0, options.findIndex((o) => o.slug === value));

  const show = () => {
    setActive(chosen);
    setOpen(true);
    buttonRef.current.focus({ preventScroll: true }); // Safari does not focus a clicked button
  };
  const choose = (index) => {
    setOpen(false);
    if (index !== chosen) onChange(options[index].slug);
  };

  /** Moves the highlight by keyboard and keeps it inside the visible part of the list. */
  const move = (index) => {
    const next = Math.max(0, Math.min(options.length - 1, index));
    setActive(next);
    const list = listRef.current;
    const item = list.children[next];
    if (item.offsetTop < list.scrollTop) list.scrollTop = item.offsetTop - 6;
    else if (item.offsetTop + item.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = item.offsetTop + item.offsetHeight - list.clientHeight + 6;
  };

  useEffect(() => {
    if (!open) return;
    const list = listRef.current;
    const item = list.children[chosen];
    list.scrollTop = Math.max(0, item.offsetTop - list.clientHeight / 2);
    // Bring the end of the list on screen, but never push the button off the top.
    const hidden = list.getBoundingClientRect().bottom - window.innerHeight + 12;
    if (hidden > 0) {
      const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      window.scrollBy({ top: Math.min(hidden, Math.max(0, buttonRef.current.getBoundingClientRect().top - 12)), behavior: calm ? "auto" : "smooth" });
    }
    const outside = (event) => !rootRef.current?.contains(event.target) && setOpen(false);
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open, chosen]);

  const onKeyDown = (event) => {
    const { key } = event;
    const steps = { ArrowDown: active + 1, ArrowUp: active - 1, Home: 0, End: options.length - 1 };
    const typing = key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey;
    const fresh = event.timeStamp - typed.current.at > 600;
    if (key === "Escape") {
      if (!open) return;
      setOpen(false);
    } else if (key in steps) {
      if (open) move(steps[key]);
      else show();
    } else if (key === "Enter" || (key === " " && (fresh || !typed.current.text))) {
      if (open) choose(active);
      else show();
    } else if (typing) {
      typed.current = { text: (fresh ? "" : typed.current.text) + fold(key), at: event.timeStamp };
      const found = options.findIndex((o) => fold(o.label).startsWith(typed.current.text));
      if (!open) show();
      if (found >= 0) requestAnimationFrame(() => listRef.current && move(found));
    } else return;
    event.preventDefault();
  };

  return (
    <div ref={rootRef} className={`dropdown ${className}`}>
      <span className="label" id={`${id}-label`}>
        {label}
      </span>
      <button
        ref={buttonRef}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-labelledby={`${id}-label ${id}-value`}
        aria-activedescendant={open ? `${id}-${active}` : undefined}
        className={`dropdown-button ${marked ? "is-marked" : ""}`}
        onClick={() => (open ? setOpen(false) : show())}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
      >
        <span id={`${id}-value`}>{options[chosen].label}</span>
        <svg width="14" height="9" viewBox="0 0 12 8" fill="none" aria-hidden="true">
          <path stroke="currentColor" strokeWidth="1.5" d="m1 1.5 5 5 5-5" />
        </svg>
      </button>
      {/* Pressing an option must not take the focus from the button. */}
      <ul ref={listRef} id={`${id}-list`} role="listbox" aria-labelledby={`${id}-label`} hidden={!open} className="dropdown-list" onMouseDown={(event) => event.preventDefault()}>
        {options.map((option, index) => (
          <li
            key={option.slug}
            id={`${id}-${index}`}
            role="option"
            aria-selected={index === chosen}
            className={open && index === active ? "is-active" : undefined}
            onMouseMove={() => index !== active && setActive(index)}
            onClick={() => choose(index)}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m5 12.5 4.5 4.5L19 7.5" />
            </svg>
            <span>{option.label}</span>
            <small>{option.count}</small>
          </li>
        ))}
      </ul>
    </div>
  );
}
