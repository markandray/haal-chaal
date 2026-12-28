// Keeps the grandparent's own voice next to their letter, in this browser only.
// IndexedDB, because a few recordings would fill localStorage.
const STORE = "recordings";

function inStore(mode, work) {
  return new Promise((done, fail) => {
    const opening = indexedDB.open("haal-chaal", 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore(STORE);
    opening.onerror = () => fail(opening.error);
    opening.onsuccess = () => {
      const db = opening.result;
      const all = db.transaction(STORE, mode);
      const request = work(all.objectStore(STORE));
      all.oncomplete = () => { db.close(); done(request?.result); };
      all.onabort = () => { db.close(); fail(all.error); };
    };
  });
}

// The letter still works without its recording, so none of these throw.
const orNothing = (error) => { console.warn("Recordings aren't available:", error?.message); };

export const saveRecording = (letterId, recording) => inStore("readwrite", (s) => s.put(recording, letterId)).catch(orNothing);

export const loadRecording = (letterId) => inStore("readonly", (s) => s.get(letterId)).catch(orNothing);

/** Deletes every recording whose letter is gone. */
export const keepRecordings = (letterIds) => inStore("readwrite", (s) => {
  s.getAllKeys().onsuccess = (event) => {
    for (const id of event.target.result) if (!letterIds.includes(id)) s.delete(id);
  };
}).catch(orNothing);
