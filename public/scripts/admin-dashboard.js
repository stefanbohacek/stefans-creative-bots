const lastChecked = document.getElementById("last-checked");

if (lastChecked) {
  const relativeTime = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  const checkedAt = new Date(lastChecked.getAttribute("datetime")).getTime();

  lastChecked.title = new Date(checkedAt).toLocaleString("en-US", {
    timeZone: "America/New_York",
    timeZoneName: "short",
  });

  const updateLastChecked = () => {
    const seconds = Math.max(0, Math.round((Date.now() - checkedAt) / 1000));

    if (seconds < 60) {
      lastChecked.textContent = relativeTime.format(-seconds, "second");
    } else if (seconds < 3600) {
      lastChecked.textContent = relativeTime.format(
        -Math.floor(seconds / 60),
        "minute",
      );
    } else {
      lastChecked.textContent = relativeTime.format(
        -Math.floor(seconds / 3600),
        "hour",
      );
    }
  };

  updateLastChecked();
}

const linkPattern =
  /(\S+)\s+\[(https?:\/\/[^\s\[\]]+)\]|https?:\/\/[^\s\[\]]+/g;

document.querySelectorAll(".mention-text").forEach((element) => {
  const text = element.textContent;
  const fragment = document.createDocumentFragment();
  let lastIndex = 0;

  for (const match of text.matchAll(linkPattern)) {
    const link = document.createElement("a");

    link.href = match[2] || match[0];
    link.textContent = match[1] || match[0];
    link.target = "_blank";
    link.rel = "noopener noreferrer";

    fragment.append(text.slice(lastIndex, match.index), link);
    lastIndex = match.index + match[0].length;
  }

  fragment.append(text.slice(lastIndex));
  element.replaceChildren(fragment);
});

const confirmClear = (message) => {
  const answer = prompt(`${message}\n\nType CLEAR to confirm.`);
  const confirmed = answer !== null && answer.trim().toLowerCase() === "clear";

  if (answer !== null && !confirmed) {
    alert("Text didn't match, nothing was cleared.");
  }

  return confirmed;
};

const send = async (url, body) => {
  const resp = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body || {}),
  });
  const data = await resp.json();

  if (!resp.ok) {
    alert(`Failed: ${data.error}`);

    if (data.partial) {
      location.reload();
    }
  }

  return resp.ok;
};

const getResponseParts = (row) => {
  const parts = [];
  const like = row.querySelector(".respond-like");
  const boost = row.querySelector(".respond-boost");

  if (row.querySelector("textarea").value.trim()) {
    parts.push("Reply");
  }

  if (boost.checked && !boost.disabled) {
    parts.push("Boost");
  }

  if (like.checked && !like.disabled) {
    parts.push("Like");
  }

  return parts;
};

const formatParts = (parts) => {
  const words = parts.map((part, index) =>
    index === 0 ? part : part.toLowerCase(),
  );

  if (words.length === 3) {
    words[0] = `${words[0]},`;
    words[1] = `${words[1]},`;
    words[2] = `and ${words[2]}`;
  } else if (words.length === 2) {
    words[1] = `and ${words[1]}`;
  }

  return words.join(" ");
};

const updateRespondButton = (row) => {
  const parts = getResponseParts(row);
  const button = row.querySelector(".respond");

  button.textContent = parts.length ? formatParts(parts) : "Confirm";
  button.disabled = parts.length === 0;
};

document.querySelectorAll("tr[data-id]").forEach((row) => {
  if (row.querySelector(".respond")) {
    row
      .querySelectorAll("textarea, .respond-like, .respond-boost")
      .forEach((control) => {
        control.addEventListener("input", () => updateRespondButton(row));
      });

    updateRespondButton(row);

    row.querySelector(".respond").addEventListener("click", async () => {
      const parts = getResponseParts(row);
      const message = `${formatParts(parts)} for the post from ${row.dataset.from} to ${row.dataset.bot}?`;

      if (confirm(message)) {
        const succeeded = await send("/admin/dashboard/respond", {
          id: row.dataset.id,
          text: row.querySelector("textarea").value,
          like: row.querySelector(".respond-like").checked,
          boost: row.querySelector(".respond-boost").checked,
        });

        if (succeeded && confirm("Clear this mention?")) {
          await send("/admin/dashboard/clear", { id: row.dataset.id });
        }

        if (succeeded) {
          location.reload();
        }
      }
    });
  }

  const bridgyLink = row.querySelector(".respond-bridgy");

  if (bridgyLink) {
    bridgyLink.addEventListener("click", async () => {
      if (confirm("Clear this mention?")) {
        if (await send("/admin/dashboard/clear", { id: row.dataset.id })) {
          location.reload();
        }
      }
    });
  }

  row
    .querySelector("[data-action='clear']")
    .addEventListener("click", async () => {
      if (confirmClear("Clear this mention?")) {
        if (await send("/admin/dashboard/clear", { id: row.dataset.id })) {
          location.reload();
        }
      }
    });
});

const bulkConfirmations = {
  responded: "Clear all mentions with a response?",
  selected: "Clear the selected mentions?",
};

const getSelectedIds = () =>
  [...document.querySelectorAll(".select-mention:checked")].map(
    (checkbox) => checkbox.closest("tr").dataset.id,
  );

const updateSelectedButton = () => {
  const count = getSelectedIds().length;
  const button = document.getElementById("clear-selected");
  button.textContent = `Clear selected mentions (${count})`;
  button.disabled = count === 0;

  const likeButton = document.getElementById("like-clear-selected");
  likeButton.textContent = `Like and clear selected mentions (${count})`;
  likeButton.disabled = count === 0;
};

document.querySelectorAll(".select-mention").forEach((checkbox) => {
  checkbox.addEventListener("change", updateSelectedButton);

  checkbox.closest("tr").addEventListener("click", (ev) => {
    const clickedControl = ev.target.closest("a, button, textarea, input");
    const hasSelectedText = window.getSelection().toString() !== "";

    if (!clickedControl && !hasSelectedText) {
      checkbox.checked = !checkbox.checked;
      updateSelectedButton();
    }
  });
});

const selectAll = document.getElementById("select-all");

if (selectAll) {
  selectAll.addEventListener("change", () => {
    document.querySelectorAll(".select-mention").forEach((checkbox) => {
      checkbox.checked = selectAll.checked;
    });
    updateSelectedButton();
  });
}

document
  .getElementById("like-clear-selected")
  .addEventListener("click", async () => {
    if (confirmClear("Like and clear the selected mentions?")) {
      const resp = await fetch("/admin/dashboard/like-and-clear-selected", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: getSelectedIds() }),
      });
      const data = await resp.json();

      if (resp.ok) {
        if (data.failures.length) {
          alert(`Some mentions failed:\n\n${data.failures.join("\n")}`);
        }

        location.reload();
      } else {
        alert(`Failed: ${data.error}`);
      }
    }
  });

document.querySelectorAll(".clear-bulk").forEach((button) => {
  button.addEventListener("click", async () => {
    const scope = button.dataset.scope;

    if (confirmClear(bulkConfirmations[scope])) {
      const resp = await fetch(`/admin/dashboard/clear-${scope}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ids: scope === "selected" ? getSelectedIds() : [],
        }),
      });
      const data = await resp.json();

      if (resp.ok) {
        location.reload();
      } else {
        alert(`Failed: ${data.error}`);
      }
    }
  });
});
