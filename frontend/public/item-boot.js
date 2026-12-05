/* Hide the item hero shell if the boot image fails to load. CSP forbids inline onerror. */
(function () {
  var box = document.getElementById("item-boot-photo");
  if (!box) return;
  var img = box.querySelector("img");
  if (!img) return;
  var hide = function () { box.style.display = "none"; };
  img.addEventListener("error", hide);
  if (img.complete && img.naturalWidth === 0) hide();
})();
