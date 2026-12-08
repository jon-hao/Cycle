window.CyclePages = window.CyclePages || {};

window.CyclePages.insight = (function () {
  let tab = "news";

  async function render(root, opts) {
    const soft = opts && opts.soft;
    const force = opts && opts.force;

    root.innerHTML = `
      <section class="panel insight-panel${soft ? "" : " page-loading"}"${
        soft ? "" : ' aria-busy="true"'
      }>
        <div class="insight-sticky pane-sticky">
          <div class="pane-sticky-bar">
            <h2 class="pane-sticky-title">${window.t("navInsight")}</h2>
            <div class="seg seg-compact insight-seg" id="insightTabs">
              <button type="button" data-tab="news" class="${tab === "news" ? "active" : ""}">${window.t("insightNews")}</button>
              <button type="button" data-tab="calendar" class="${tab === "calendar" ? "active" : ""}">${window.t("insightCalendar")}</button>
            </div>
          </div>
        </div>
        <div id="insightBody"></div>
      </section>`;

    const body = root.querySelector("#insightBody");
    root.querySelectorAll("[data-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        tab = btn.dataset.tab;
        render(root, { soft: true });
      });
    });

    try {
      if (tab === "calendar") {
        await window.CyclePages.calendar.render(body, {
          soft,
          force,
          embedded: true,
          allCountries: true,
        });
      } else {
        await window.CyclePages.news.render(body, {
          soft,
          force,
          embedded: true,
        });
      }
    } finally {
      const panel = root.querySelector(".insight-panel");
      if (panel) {
        panel.classList.remove("page-loading");
        panel.removeAttribute("aria-busy");
      }
    }
  }

  return { render };
})();
