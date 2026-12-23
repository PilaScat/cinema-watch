const list = document.querySelector("[data-theatre-list]");
const chosen = document.querySelector("[data-chosen-theatres]");
const filter = document.querySelector("[data-theatre-filter]");

function plain(text) {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function chipOf(box) {
  const chip = document.querySelector("template[data-chosen-theatre]").content.firstElementChild.cloneNode(true);
  chip.querySelector("span").textContent = box.dataset.name;
  chip.addEventListener("click", () => {
    const position = [...chosen.children].indexOf(chip);
    box.checked = false;
    box.dispatchEvent(new Event("change", { bubbles: true }));
    (chosen.children[position] ?? chosen.lastElementChild ?? filter).focus();
  });
  return chip;
}

function showChosen() {
  chosen.replaceChildren(...[...list.querySelectorAll("input[name=theatre]:checked")].map(chipOf));
}

function bindFilter() {
  const rows = [...list.querySelectorAll("[data-theatre-row]")].map((row) => ({ row, names: plain(row.dataset.search).split(" ") }));
  const groups = [...list.querySelectorAll("[data-theatre-group]")].map((group) => ({ group, open: group.open }));
  let filtering = false;
  const none = document.querySelector("[data-theatre-none]");
  filter.addEventListener("input", () => {
    const words = plain(filter.value).split(" ").filter((word) => word !== "");
    const wasFiltering = filtering;
    filtering = words.length > 0;
    let found = 0;
    rows.forEach(({ row, names }) => {
      const match = words.every((word) => names.some((name) => name.startsWith(word)));
      row.hidden = !match;
      if (match) found += 1;
    });
    groups.forEach((entry) => {
      if (!wasFiltering) entry.open = entry.group.open;
      entry.group.hidden = entry.group.querySelector("[data-theatre-row]:not([hidden])") === null;
      entry.group.open = filtering || entry.open;
    });
    none.hidden = found > 0;
  });
  filter.addEventListener("keydown", (event) => {
    if (event.key === "Enter") event.preventDefault();
  });
}

if (list && chosen && filter) {
  list.addEventListener("change", showChosen);
  bindFilter();
  showChosen();
}
