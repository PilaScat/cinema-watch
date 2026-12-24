import type { Child } from "hono/jsx";
import { raw } from "hono/html";
import { iconSet, type IconName } from "./icon-set.js";

export function cx(...names: Array<string | false | null | undefined>): string {
  return names.filter(Boolean).join(" ");
}

export function Icon(props: { name: IconName; class?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      class={cx("size-4 shrink-0", props.class)}
    >
      {raw(iconSet[props.name])}
    </svg>
  );
}

export const displayClass = "font-display text-2xl tracking-wide";
export const tileClass = "rounded-xl border border-border bg-surface";
export const linkTileClass = `${tileClass} hover:border-muted`;
export const textLinkClass = "font-semibold underline decoration-muted underline-offset-4 hover:decoration-foreground";
export const rowLinkClass = "flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-0.5 py-3 hover:underline";
export const selectedClass = "border-foreground bg-foreground text-background";
const plainSummaryClass = "list-none [&::-webkit-details-marker]:hidden";
const focusClass = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

export function SectionTitle(props: { children: Child }) {
  return <h2 class={cx("mb-3 text-muted", displayClass)}>{props.children}</h2>;
}

export function TextLink(props: { href: string; children: Child; class?: string }) {
  return (
    <a href={props.href} class={cx(textLinkClass, props.class)}>
      {props.children}
    </a>
  );
}

export function Rows(props: { children: Child; class?: string }) {
  return <ul class={cx("flex flex-col divide-y divide-border", props.class)}>{props.children}</ul>;
}

export function PageHeader(props: { title: string; description?: string; actions?: Child; back?: { href: string; label: string }; meta?: Child }) {
  return (
    <div class="mb-6">
      {props.back ? (
        <a href={props.back.href} class={cx("mb-2 -ml-1 inline-flex items-center gap-1.5 rounded-md px-1 py-1 text-sm font-semibold text-muted hover:text-foreground", focusClass)}>
          <Icon name="arrowLeft" />
          {props.back.label}
        </a>
      ) : null}
      <div class="flex flex-wrap items-end justify-between gap-3">
        <div class="min-w-0">
          <h1 class="font-display text-4xl tracking-wide sm:text-5xl">{props.title}</h1>
          {props.description ? <p class="mt-1 text-muted">{props.description}</p> : null}
          {props.meta ? <div class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">{props.meta}</div> : null}
        </div>
        {props.actions ? <div class="relative flex flex-wrap items-center gap-2">{props.actions}</div> : null}
      </div>
    </div>
  );
}

export function Card(props: { title?: string; actions?: Child; children?: Child; class?: string; id?: string }) {
  return (
    <section id={props.id} class={cx(tileClass, "p-4 sm:p-5", props.class)}>
      {props.title || props.actions ? (
        <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
          {props.title ? <h2 class={displayClass}>{props.title}</h2> : <span />}
          {props.actions ? <div class="relative flex flex-wrap items-center gap-2">{props.actions}</div> : null}
        </div>
      ) : null}
      {props.children}
    </section>
  );
}

export type Variant = "primary" | "secondary" | "outline" | "ghost" | "danger";
export type Size = "md" | "sm" | "icon";

const variants: Record<Variant, string> = {
  primary: "bg-primary text-primary-foreground hover:bg-primary-hover",
  secondary: "bg-surface-2 text-foreground hover:bg-border",
  outline: "border border-border bg-transparent text-foreground hover:bg-surface-2",
  ghost: "bg-transparent text-foreground hover:bg-surface-2",
  danger: "bg-transparent text-danger hover:bg-danger-soft",
};

const sizes: Record<Size, string> = {
  md: "h-10 px-4 text-sm",
  sm: "h-8 px-3 text-sm",
  icon: "h-8 w-8",
};

export function buttonClass(variant: Variant = "secondary", size: Size = "md"): string {
  return cx(
    "inline-flex items-center justify-center gap-2 rounded-lg font-semibold transition-colors disabled:opacity-60",
    focusClass,
    variants[variant],
    sizes[size],
  );
}

export interface ButtonProps {
  label: string;
  icon?: IconName;
  variant?: Variant;
  size?: Size;
  type?: "submit" | "button";
  name?: string;
  value?: string;
  form?: string;
  formaction?: string;
  confirm?: string;
  iconClass?: string | undefined;
}

export function Button(props: ButtonProps) {
  const iconOnly = props.size === "icon";
  return (
    <button
      type={props.type ?? "submit"}
      class={buttonClass(props.variant, props.size)}
      name={props.name}
      value={props.value}
      form={props.form}
      formaction={props.formaction}
      data-confirm={props.confirm}
      title={iconOnly ? props.label : undefined}
      aria-label={iconOnly ? props.label : undefined}
    >
      {props.icon ? <Icon name={props.icon} class={cx("busy-icon", props.iconClass)} /> : null}
      {iconOnly ? null : <span data-label>{props.label}</span>}
    </button>
  );
}

export function LinkButton(props: { href: string; label: string; icon?: IconName; variant?: Variant; size?: Size; external?: boolean; class?: string }) {
  const iconOnly = props.size === "icon";
  return (
    <a
      href={props.href}
      class={cx(buttonClass(props.variant, props.size), props.class)}
      title={iconOnly ? props.label : undefined}
      aria-label={iconOnly ? props.label : undefined}
      target={props.external ? "_blank" : undefined}
      rel={props.external ? "noopener noreferrer" : undefined}
    >
      {props.icon ? <Icon name={props.icon} /> : null}
      {iconOnly ? null : <span>{props.label}</span>}
    </a>
  );
}

export function PreviewButton(props: { url: string; label: string; title: string }) {
  return (
    <button
      type="button"
      data-preview={props.url}
      aria-expanded="false"
      title={props.title}
      class={cx(buttonClass("outline", "sm"), "aria-expanded:bg-surface-2")}
    >
      <Icon name="armchair" class="busy-icon" />
      <span class="max-sm:sr-only">{props.label}</span>
    </button>
  );
}

export function PreviewPanel() {
  return <div data-preview-panel hidden class="w-full"></div>;
}

export function ActionForm(props: { action: string; children: Child; class?: string }) {
  return (
    <form method="post" action={props.action} class={cx("inline", props.class)}>
      {props.children}
    </form>
  );
}

export type Tone = "neutral" | "success" | "gold" | "danger" | "muted";

const tones: Record<Tone, string> = {
  neutral: "bg-surface-2 text-foreground",
  success: "bg-success-soft text-success",
  gold: "bg-gold-soft text-gold",
  danger: "bg-danger-soft text-danger",
  muted: "bg-transparent text-muted border border-border",
};

export function Badge(props: { tone?: Tone; children: Child }) {
  return (
    <span class={cx("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold", tones[props.tone ?? "neutral"])}>
      {props.children}
    </span>
  );
}

const controlClass = "w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-ring";

export const inputClass = `h-10 ${controlClass}`;
export const textareaClass = `py-2 ${controlClass}`;

export function FilePicker(props: { id: string; name: string; accept: string; choose: string; none: string; required?: boolean }) {
  return (
    <div class="flex w-full max-w-md min-w-0 items-center rounded-lg border border-border bg-background text-sm">
      <input id={props.id} name={props.name} type="file" accept={props.accept} required={props.required} data-file-input class="peer sr-only" />
      <label
        for={props.id}
        class="inline-flex h-10 shrink-0 cursor-pointer items-center gap-2 rounded-l-lg border-r border-border bg-surface-2 px-4 font-semibold hover:bg-border peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring"
      >
        <Icon name="upload" />
        {props.choose}
      </label>
      <span data-file-name data-empty={props.none} class="min-w-0 truncate px-3 text-muted">
        {props.none}
      </span>
    </div>
  );
}

export function Field(props: { label: string; for: string; hint?: string; error?: string; children: Child }) {
  return (
    <div class="flex min-w-0 flex-col gap-1.5">
      <label for={props.for} class="text-sm font-semibold">
        {props.label}
      </label>
      {props.children}
      {props.hint ? <p class="text-xs text-muted">{props.hint}</p> : null}
      {props.error ? <p class="text-xs font-semibold text-danger">{props.error}</p> : null}
    </div>
  );
}

export function Stat(props: { label: string; value?: string | number; tone?: "gold"; class?: string; children?: Child }) {
  return (
    <div class={cx(tileClass, "px-4 py-3", props.class)}>
      <dt class="text-sm font-semibold text-muted">{props.label}</dt>
      {props.value === undefined ? null : <dd class={cx("font-display text-4xl leading-tight tracking-wide", props.tone === "gold" && "text-gold")}>{props.value}</dd>}
      {props.children ? <dd class="mt-1.5 flex flex-wrap gap-1.5">{props.children}</dd> : null}
    </div>
  );
}

export function Chips(props: { items: string[]; tone?: Tone; class?: string }) {
  return (
    <ul class={cx("flex flex-wrap gap-1.5", props.class)}>
      {props.items.map((item) => (
        <li>
          <Badge tone={props.tone}>{item}</Badge>
        </li>
      ))}
    </ul>
  );
}

export function Empty(props: { text: string; hint?: Child }) {
  return (
    <div class="rounded-xl border border-dashed border-border p-8 text-center">
      <p class="font-semibold">{props.text}</p>
      {props.hint ? <p class="mt-1 text-sm text-muted">{props.hint}</p> : null}
    </div>
  );
}

export function Notice(props: { tone?: Tone; id?: string; children: Child }) {
  return (
    <div id={props.id} class={cx("mb-4 flex items-center gap-2 rounded-lg px-3 py-2 text-sm", tones[props.tone ?? "neutral"])}>
      <Icon name="circleAlert" />
      <div>{props.children}</div>
    </div>
  );
}

export function MoreMenu(props: { label: string; shortLabel?: string; icon?: IconName; size?: Size; align?: "start" | "end"; children: Child }) {
  return (
    <details data-menu class="sm:relative">
      <summary class={cx(buttonClass("outline", props.size), "cursor-pointer", plainSummaryClass)}>
        <Icon name={props.icon ?? "ellipsis"} />
        {props.shortLabel ? <span class="sm:hidden">{props.shortLabel}</span> : null}
        <span class={props.shortLabel ? "max-sm:hidden" : props.icon === undefined ? "max-sm:sr-only" : undefined}>{props.label}</span>
      </summary>
      <div
        class={cx(
          "absolute top-full left-0 z-20 mt-1 flex min-w-60 flex-col rounded-xl border border-border bg-surface p-1 shadow-lg [&_a]:w-full [&_a]:justify-start [&_button]:h-auto [&_button]:min-h-10 [&_button]:w-full [&_button]:justify-start [&_button]:py-2 [&_button]:text-left [&_form]:w-full",
          props.align !== "start" && "sm:right-0 sm:left-auto",
        )}
      >
        {props.children}
      </div>
    </details>
  );
}

export function SaveBar(props: { children: Child }) {
  return (
    <div class="sticky bottom-(--nav-height) z-10 -mx-4 flex flex-wrap items-center gap-3 border-t border-border bg-background px-4 py-3 sm:bottom-0 sm:mx-0 sm:px-0">
      {props.children}
    </div>
  );
}

export function Pill(props: { type: "checkbox" | "radio"; name: string; value: string; label: string; checked: boolean }) {
  return (
    <label class="inline-flex h-9 cursor-pointer items-center rounded-full border border-border bg-background px-4 text-sm font-semibold text-muted transition-colors hover:text-foreground has-checked:border-foreground has-checked:bg-foreground has-checked:text-background has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring">
      <input type={props.type} name={props.name} value={props.value} checked={props.checked} class="sr-only" />
      {props.label}
    </label>
  );
}

export function Pills(props: { children: Child }) {
  return <div class="flex flex-wrap gap-2">{props.children}</div>;
}

export function Disclosure(props: { title: string; value?: string | undefined; open?: boolean; children: Child }) {
  return (
    <details open={props.open} class="group border-t border-border">
      <summary class={cx("flex min-h-12 cursor-pointer items-center gap-3 rounded-md py-2 text-sm", plainSummaryClass, focusClass)}>
        <span class="font-semibold">{props.title}</span>
        <span class="ml-auto min-w-0 truncate text-muted">{props.value}</span>
        <Icon name="chevronDown" class="text-muted transition-transform group-open:rotate-180" />
      </summary>
      <div class="pt-1 pb-5">{props.children}</div>
    </details>
  );
}

export const segmentClass = cx(
  "inline-flex items-center gap-2 rounded px-3 text-sm font-semibold text-muted transition-colors hover:text-foreground aria-pressed:bg-surface-2 aria-pressed:text-foreground",
  focusClass,
);

export function Segments(props: { label: string; children: Child }) {
  return (
    <div class="flex flex-col gap-1.5">
      <span class="text-sm font-semibold">{props.label}</span>
      <div class="flex h-10 w-fit rounded-lg border border-border p-1" role="group" aria-label={props.label}>
        {props.children}
      </div>
    </div>
  );
}
