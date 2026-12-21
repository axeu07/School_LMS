/**
 * The Android app (mobile/) shows this web app in a WebView, which can't save
 * a download or print by itself. LessonBoxPlugin.java provides these
 * functions; in a browser the object doesn't exist.
 */
type AndroidApp = {
  /** Saves a file to Downloads. `base64` is the file's content. */
  saveFile: (name: string, type: string, base64: string) => void;
  /** Opens Android's print dialog for the current page. */
  print: (title: string) => void;
  /** Whether the latest location came from a fake-location app. */
  fakeLocation?: () => boolean;
};

export function androidApp() {
  return (window as { LessonBoxAndroid?: AndroidApp }).LessonBoxAndroid;
}

/** Prints the page, in a browser or in the Android app. */
export function printPage() {
  const app = androidApp();
  if (app) app.print(document.title);
  else window.print();
}
