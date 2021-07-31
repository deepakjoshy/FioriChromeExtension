var l = location;
if (l.href.includes("/sap/bc/ui2/flp")) {
  l.href=l.href.replace(l.hash,newhash.hash);
}
