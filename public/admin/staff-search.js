(() => {
  const query = document.getElementById("adminStaffSearch");
  const rows = document.getElementById("staffBody");
  const count = document.getElementById("adminStaffCount");
  if (!query || !rows || !count) return;
  function filter() {
    const needle = query.value.trim().toLowerCase();
    const staff = Array.from(rows.querySelectorAll("tr[data-uid]"));
    let shown = 0;
    for (const row of staff) {
      const identity = Array.from(row.cells).slice(0, 3).map(cell => cell.textContent).join(" ").toLowerCase();
      row.hidden = Boolean(needle && !identity.includes(needle));
      if (!row.hidden) shown++;
    }
    count.textContent = staff.length ? `${shown} of ${staff.length} staff` : "";
  }
  query.addEventListener("input", filter);
  new MutationObserver(filter).observe(rows, {childList: true});
  filter();
})();
