/**
 * Ask before something that cannot be taken back, in the app's own box: a
 * sheet from the bottom on phones, a small box on wide screens. Resolves to
 * whether the person agreed. Escape and a tap outside mean no.
 */
export function ask({
  title,
  body,
  action,
}: {
  title: string;
  body: string;
  /** What agreeing does, on its button. */
  action: string;
}): Promise<boolean> {
  return new Promise((resolve) => {
    const box = document.createElement("dialog");
    box.className = "ask";
    box.setAttribute("role", "alertdialog");
    box.setAttribute("aria-label", title);
    // The box, not a button: Enter must not answer by accident.
    box.tabIndex = -1;
    box.autofocus = true;
    const heading = document.createElement("h2");
    heading.textContent = title;
    const text = document.createElement("p");
    text.textContent = body;
    let answered = false;
    const answer = (agreed: boolean) => {
      if (answered) return;
      answered = true;
      resolve(agreed);
      box.classList.add("leaving");
      const playing = box.getAnimations({ subtree: true });
      void Promise.allSettled(playing.map((a) => a.finished)).then(() => {
        box.close();
        box.remove();
      });
    };
    const button = (label: string, className: string, agreed: boolean) => {
      const element = document.createElement("button");
      element.type = "button";
      element.className = className;
      element.textContent = label;
      element.addEventListener("click", () => answer(agreed));
      return element;
    };
    box.append(
      heading,
      text,
      button(action, "settings-action danger-text", true),
      button("Cancel", "settings-action", false),
    );
    box.addEventListener("cancel", (event) => {
      event.preventDefault();
      answer(false);
    });
    box.addEventListener("click", (event) => {
      if (event.target === box) answer(false);
    });
    document.body.append(box);
    box.showModal();
  });
}
