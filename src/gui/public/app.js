"use strict";

const $ = (selector) => document.querySelector(selector);
const token = $('meta[name="archive-token"]').content;
const state = {
  photos: [],
  photo: null,
  people: [],
  revisions: {},
  person: null,
  isNew: false,
  initialValues: {},
  busy: false,
};
const fields = [
  "fullName",
  "yearOfBirth",
  "placeOfBirth",
  "wikitreeId",
  "gedcomId",
  "mainImage",
  "wt_preferred_name",
  "wt_proper_name",
  "wt_middle_name",
  "wt_other_nicknames",
  "wt_last_name",
  "wt_current_name",
];
const form = $("#person-form");
const importForm = $("#gedcom-import-form");

function status(text, error = false) {
  $("#status").textContent = text;
  $("#status").classList.toggle("error", error);
}

async function api(url, data) {
  const options =
    data === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Archive-Token": token },
          body: JSON.stringify(data),
        };
  const response = await fetch(url, options);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || `Request failed (${response.status})`);
  return result;
}

function renderPhotos() {
  const list = $("#photo-list");
  list.replaceChildren();
  const filter = $("#photo-search").value.toLowerCase();
  const photos = state.photos.filter((photo) => photo.toLowerCase().includes(filter));
  $("#photo-count").textContent = `${photos.length} of ${state.photos.length} images`;
  for (const photo of photos) {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = photo;
    button.classList.toggle("selected", photo === state.photo);
    button.addEventListener("click", () => void selectPhoto(photo));
    item.append(button);
    list.append(item);
  }
}

function updateButtons() {
  const ext = state.photo?.split(".").pop().toLowerCase();
  const valid = {
    collage: ["jpg", "jpeg", "tif", "tiff", "png", "webp", "gif", "avif"].includes(ext),
    "copy-metadata": ["jpg", "jpeg", "tif", "tiff"].includes(ext),
    "delete-faces": ["jpg", "jpeg", "tif", "tiff"].includes(ext),
    "convert-psd": ext === "psd",
    site: true,
    "update-all": true,
  };
  document.querySelectorAll("[data-action]").forEach((button) => {
    button.disabled = state.busy || !valid[button.dataset.action];
  });
  form.querySelector('button[type="submit"]').disabled = state.busy;
  form.querySelectorAll("input").forEach((input) => {
    input.disabled = state.busy;
  });
  document.querySelectorAll("#people-list button").forEach((button) => {
    button.disabled = state.busy;
  });
  $("#new-person").disabled = state.busy;
  $("#refresh-people").disabled = state.busy;
  $("#open-site").setAttribute("aria-disabled", String(state.busy));
  $("#update-person").disabled = state.busy || state.isNew || !state.person;
  importForm.querySelectorAll("input, select, button").forEach((control) => {
    control.disabled = state.busy;
  });
}

async function loadPhotos() {
  const result = await api("/api/photos");
  state.photos = result.photos;
  if (state.photo && !state.photos.includes(state.photo)) {
    state.photo = null;
    $("#photo-content").hidden = true;
    $("#photo-hint").hidden = false;
    $("#photo-title").textContent = "Choose a photo";
  }
  renderPhotos();
  updateButtons();
}

async function selectPhoto(photo, { throwOnError = false } = {}) {
  state.photo = photo;
  renderPhotos();
  updateButtons();
  $("#photo-title").textContent = photo;
  $("#photo-hint").hidden = true;
  $("#photo-content").hidden = false;
  $("#metadata").textContent = "Loading metadata…";
  $("#faces").textContent = "Loading face tags…";
  $("#preview-error").hidden = true;
  const preview = $("#photo-preview");
  preview.hidden = false;
  preview.src = `/api/preview?path=${encodeURIComponent(photo)}`;
  try {
    const { metadata } = await api(`/api/photo?path=${encodeURIComponent(photo)}`);
    if (state.photo !== photo) return;
    $("#metadata").textContent = JSON.stringify(metadata, null, 2);
    const faces = Object.fromEntries(
      Object.entries(metadata).filter(([key]) => /region|face|personinimage/i.test(key)),
    );
    $("#faces").textContent = Object.keys(faces).length
      ? JSON.stringify(faces, null, 2)
      : "No face-region metadata found.";
  } catch (error) {
    if (state.photo !== photo) return;
    $("#metadata").textContent = `Could not read metadata: ${error.message}`;
    $("#faces").textContent = "Face tags could not be read.";
    if (throwOnError) throw error;
    status(error.message, true);
  }
}

function renderPeople() {
  const list = $("#people-list");
  list.replaceChildren();
  const filter = $("#people-search").value.toLowerCase();
  for (const person of state.people.filter((entry) =>
    `${entry.key} ${entry.entry.fullName ?? ""} ${entry.entry.calc_display_name ?? ""}`
      .toLowerCase()
      .includes(filter),
  )) {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.disabled = state.busy;
    button.textContent = `${person.key} — ${person.entry.calc_display_name || person.entry.fullName || ""}`;
    button.classList.toggle("selected", person.key === state.person?.key && !state.isNew);
    button.addEventListener("click", () => {
      if (confirmDiscardPerson()) selectPerson(person);
    });
    item.append(button);
    list.append(item);
  }
}

function confirmDiscardPerson() {
  if (form.hidden) return true;
  const changed =
    form.elements.namedItem("key").value !== (state.person?.key ?? "") ||
    fields.some((field) => form.elements.namedItem(field).value !== state.initialValues[field]);
  return !changed || window.confirm("Discard unsaved person edits?");
}

function selectPerson(person) {
  state.person = person;
  state.isNew = !person;
  form.hidden = false;
  $("#person-hint").hidden = true;
  $("#person-heading").textContent = person ? `Edit ${person.key}` : "Add person";
  form.elements.namedItem("key").value = person?.key ?? "";
  for (const field of fields) {
    const value = person?.entry[field];
    form.elements.namedItem(field).value =
      typeof value === "string" || typeof value === "number" ? String(value) : "";
  }
  state.initialValues = Object.fromEntries(
    fields.map((field) => [field, form.elements.namedItem(field).value]),
  );
  renderPeople();
  updateButtons();
}

async function loadPeople() {
  const result = await api("/api/people");
  state.people = result.people;
  state.revisions = result.revisions;
  $("#people-warning").hidden = result.warnings.length === 0;
  $("#people-warning").textContent = result.warnings.join("\n");
  if (state.person) {
    const current = state.people.find((person) => person.key === state.person.key);
    if (current) selectPerson(current);
    else {
      state.person = null;
      form.hidden = true;
      $("#person-hint").hidden = false;
    }
  }
  renderPeople();
  updateButtons();
}

async function runOperation(data) {
  status("Running…");
  $("#output").textContent = "Operation in progress. Please wait.";
  try {
    const result = await api("/api/run", data);
    $("#output").textContent = result.output;
    status("Operation completed.");
    try {
      if (["collage", "copy-metadata", "delete-faces", "convert-psd"].includes(data.action)) {
        await loadPhotos();
        if (state.photo) await selectPhoto(state.photo, { throwOnError: true });
      }
      if (data.action === "import-person") {
        state.person = { key: result.personKey };
        state.isNew = false;
        $("#people-search").value = "";
        await loadPeople();
      } else if (["update-all", "update-person"].includes(data.action)) await loadPeople();
    } catch (error) {
      status(`Operation completed, but refreshing the view failed: ${error.message}`, true);
    }
    return true;
  } catch (error) {
    $("#output").textContent = error.message;
    status("Operation failed. See output for details.", true);
    return false;
  }
}

async function perform(data, confirmation) {
  if (!window.confirm(confirmation)) return;
  state.busy = true;
  updateButtons();
  try {
    await runOperation(data);
  } finally {
    state.busy = false;
    updateButtons();
  }
}

function renderFaceTagReview(groups, warnings) {
  const container = $("#delete-faces-review");
  container.replaceChildren();
  if (warnings.length) {
    const warning = document.createElement("p");
    warning.className = "warning";
    warning.textContent = `ExifTool reported warnings; the review may be incomplete:\n${warnings.join("\n")}`;
    container.append(warning);
  }
  if (!groups.length) {
    const empty = document.createElement("p");
    empty.textContent = "No face-region or person-name metadata was found.";
    container.append(empty);
    return;
  }
  for (const group of groups) {
    const section = document.createElement("section");
    section.className = "face-tag-group";
    const heading = document.createElement("h3");
    heading.textContent = group.format;
    const tag = document.createElement("p");
    tag.className = "muted";
    tag.textContent = `${group.tag} — ${group.removed ? "will be removed" : "not removed by this operation"}`;
    const names = document.createElement("p");
    names.textContent = group.names.length
      ? `Names: ${group.names.join(", ")}`
      : "No names found in this metadata.";
    const details = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = "Show full metadata";
    const value = document.createElement("pre");
    value.textContent = JSON.stringify(group.value, null, 2);
    details.append(summary, value);
    section.append(heading, tag, names, details);
    container.append(section);
  }
}

async function reviewAndDeleteFaces() {
  if (!state.photo || state.busy) return;
  const photo = state.photo;
  const dialog = $("#delete-faces-dialog");
  const review = $("#delete-faces-review");
  const confirm = $("#confirm-delete-faces");
  state.busy = true;
  updateButtons();
  $("#delete-faces-photo").textContent = photo;
  review.textContent = "Reading current face metadata…";
  confirm.disabled = true;
  dialog.returnValue = "cancel";
  dialog.showModal();
  dialog.querySelector('button[value="cancel"]').focus();
  const closed = new Promise((resolve) => {
    dialog.addEventListener("close", () => resolve(dialog.returnValue), { once: true });
  });
  try {
    const result = await Promise.race([
      api(`/api/face-tags?path=${encodeURIComponent(photo)}`),
      closed.then(() => null),
    ]);
    if (!result) return;
    renderFaceTagReview(result.groups, result.warnings);
    confirm.disabled = !result.groups.some((group) => group.removed);
    if ((await closed) === "delete") {
      await runOperation({ action: "delete-faces", photo, faceTagRevision: result.revision });
    }
  } catch (error) {
    if (dialog.open) {
      review.textContent = `Could not read face metadata: ${error.message}`;
      await closed;
    }
    status(error.message, true);
    $("#output").textContent = error.message;
  } finally {
    state.busy = false;
    updateButtons();
  }
}

const confirmations = {
  collage:
    "Create a collage export? Existing export files for this photo may be overwritten. No backup is created.",
  "copy-metadata":
    "Copy metadata from all matching JPGs to TIFFs in this photo's folder? TIFF metadata will be modified. No backup is created.",
  "convert-psd":
    "Convert the selected PSD to TIFF? An existing TIFF may be overwritten. No backup is created.",
  site: "Generate the archive site? The entire configured site output directory will be deleted and rebuilt. No backup is created.",
  "update-all":
    "Recalculate display names in all person files? These files will be modified and unsaved form edits discarded. No backup is created.",
};
$("#open-site").addEventListener("click", async (event) => {
  event.preventDefault();
  if (state.busy) return;
  state.busy = true;
  updateButtons();
  status("Opening archive site in Firefox…");
  try {
    const result = await api("/api/open-site", {});
    status(result.output);
    $("#output").textContent = result.output;
  } catch (error) {
    status(error.message, true);
    $("#output").textContent = error.message;
  } finally {
    state.busy = false;
    updateButtons();
  }
});
document.querySelectorAll("[data-action]").forEach((button) => {
  button.addEventListener("click", () => {
    const action = button.dataset.action;
    if (action === "delete-faces") {
      void reviewAndDeleteFaces();
      return;
    }
    void perform(
      { action, photo: state.photo, coordinates: $("#coordinates").value },
      confirmations[action],
    );
  });
});
$("#update-person").addEventListener("click", () => {
  if (!state.person) return;
  const personId = state.person.key.split("_")[0].toUpperCase();
  void perform(
    { action: "update-person", personId },
    "Update this person's missing WikiTree fields? The person file will be modified, and unsaved form edits will be discarded. No backup is created.",
  );
});
importForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (state.busy || !confirmDiscardPerson()) return;
  const data = Object.fromEntries(new FormData(importForm));
  await perform(
    { action: "import-person", ...data },
    `Import ${data.gedcomId} into persons-${data.prefix}.json? A new entry will be created if no duplicate is found. No backup is created.`,
  );
});
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const key = form.elements.namedItem("key").value.trim();
  const expectedRevision = state.isNew ? state.revisions[key.slice(0, 2)] : state.person?.revision;
  if (!expectedRevision) {
    status("Enter a person key with a supported prefix: TM, TF, NM, NF, EX or CU.", true);
    return;
  }
  const originalKey = state.isNew ? undefined : state.person?.key;
  const renamed = originalKey && originalKey !== key;
  const confirmation = renamed
    ? `Rename ${originalKey} to ${key}? Changing the prefix moves the entry to another person file. Photo filenames, face tags, collage references and generated pages will NOT be updated. Existing links may break. No backup is created.`
    : `Save ${key}? The person file will be modified. No backup is created.`;
  if (!window.confirm(confirmation)) return;
  state.busy = true;
  updateButtons();
  status("Saving person…");
  let saved = false;
  try {
    const values = Object.fromEntries(
      fields
        .map((field) => [field, form.elements.namedItem(field).value])
        .filter(([field, value]) => value !== state.initialValues[field]),
    );
    await api("/api/person", {
      key,
      originalKey,
      expectedRevision,
      isNew: state.isNew,
      values,
      targetExpectedRevision: state.revisions[key.slice(0, 2)],
    });
    saved = true;
    state.person = { key };
    state.isNew = false;
    if (renamed) $("#people-search").value = "";
    await loadPeople();
    status("Person saved.");
    $("#output").textContent = `Saved ${key}.`;
  } catch (error) {
    const text = saved
      ? `Person was saved, but refreshing the view failed: ${error.message}`
      : error.message;
    status(text, true);
    $("#output").textContent = text;
  } finally {
    state.busy = false;
    updateButtons();
  }
});
$("#photo-preview").addEventListener("error", () => {
  $("#photo-preview").hidden = true;
  $("#preview-error").hidden = false;
});
$("#photo-search").addEventListener("input", renderPhotos);
$("#people-search").addEventListener("input", renderPeople);
$("#new-person").addEventListener("click", () => {
  if (confirmDiscardPerson()) selectPerson(null);
});
$("#refresh-photos").addEventListener("click", () => {
  void loadPhotos().catch((error) => status(error.message, true));
});
$("#refresh-people").addEventListener("click", () => {
  if (confirmDiscardPerson()) void loadPeople().catch((error) => status(error.message, true));
});
void Promise.allSettled([loadPhotos(), loadPeople()]).then((results) => {
  const errors = results.filter((result) => result.status === "rejected");
  if (errors.length) status(errors.map((result) => result.reason.message).join("\n"), true);
});
