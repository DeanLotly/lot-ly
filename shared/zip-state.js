// Feature 46: which state(s) a ZIP code's first three digits belong to, for the "does this ZIP match this state?" check
// when someone saves an address. Pure data plus two small functions, no I/O.
//
// Built from public ZIP-to-state data (the us-state-county-zip dataset) plus USPS territory and military ranges. ZIP3s that
// straddle a border list every state that uses them, and ZIP3s we have no data for are simply not checked. The check is a
// safety net for typos, not an address verifier: callers let a person confirm an unusual pairing.
const RAW = "005:NY;006-007:PR;008:VI;009:PR;010-027:MA;028-029:RI;030-038:NH;039-049:ME;050-054:VT;055:MA;056-059:VT;060-062:CT;063:CT,NY;064-069:CT;070-089:NJ;090-098:AE;100:NJ,NY;101-149:NY;150-196:PA;197-199:DE;200:DC;201:VA;202-205:DC;206-219:MD;220-246:VA;247-268:WV;270-289:NC;290-299:SC;300-319:GA;320-339:FL;340:AA;341-342:FL;344:FL;346-347:FL;349:FL;350-352:AL;354-369:AL;370-374:TN;376:TN,VA;377-379:TN;380:AR,KY,TN;381-385:TN;386-387:MS;388:AL,MS;389-397:MS;400-418:KY;420-421:KY;422:KY,TN;423-427:KY;430-458:OH;460-479:IN;480-499:MI;500-508:IA;510-515:IA;516:IA,MO;520-525:IA;526:IA,MO;527:IA,IL;528:IA;530-532:WI;534-535:WI;537-549:WI;550-551:MN;553-554:MN;556-558:MN;559-561:IA,MN;562:MN,SD;563-567:MN;569:DC;570-575:SD;576:ND,SD;577:SD;580-581:ND;582:MN,ND;583-588:ND;590-591:MT;592:MT,ND;593-599:MT;600-620:IL;622-629:IL;630-631:MO;633-641:MO;644-648:MO;650-656:MO;657:AR,MO;658:MO;660-662:KS;664-678:KS;679:KS,OK;680-681:NE;683-692:NE;693:NE,SD;700-701:LA;703-708:LA;710-714:LA;716:AR;717:AR,LA;718-725:AR;726:AR,MO;727-729:AR;730-731:OK;734-738:OK;739:OK,TX;740-741:OK;743-749:OK;750-752:TX;754-770:TX;773-789:TX;790:OK,TX;791-798:TX;799:NM,TX;800-816:CO;820:CO,NE,WY;821-830:WY;831:ID,WY;832-838:ID;840-841:UT;843-844:UT;845:AZ,UT;846-847:UT;850:AZ;852-853:AZ;855:AZ,NM;856-857:AZ;859:AZ;860:AZ,UT;863-864:AZ;865:AZ,NM,UT;870-871:NM;873:AZ,NM;874-875:NM;877-883:NM;884:NM,TX;890:AZ,NV;891:NV;893:NV;894:CA,NV;895:NV;897-898:NV;900:CA;902-908:CA;910-928:CA;930-937:CA;939-941:CA;943-961:CA;962-966:AP;967:AS,HI;968:HI;969:GU,MP;970-975:OR;976:CA,OR;977-978:OR;979:ID,OR;980-986:WA;988-990:WA;991:ID,WA;992:WA;993:OR,WA;994:WA;995-999:AK";

let TABLE = null;
const table = () => {
  if (TABLE) return TABLE;
  TABLE = new Array(1000).fill(null);
  for (const seg of RAW.split(";")) {
    const [range, states] = seg.split(":");
    const [a, b] = range.split("-");
    const list = states.split(",");
    for (let i = Number(a); i <= Number(b === undefined ? a : b); i++) TABLE[i] = list;
  }
  return TABLE;
};

/** States that use this ZIP's first three digits, or null when unknown. Accepts 5 digits or ZIP+4. */
export const statesForZip = (zip) => {
  const m = /^(\d{3})\d{2}(?:-?\d{4})?$/.exec(String(zip == null ? "" : zip).trim());
  return m ? table()[Number(m[1])] : null;
};

/**
 * Compare a normalized state code with a ZIP. Returns { ok: true } when they fit (or when we can't tell), otherwise
 * { ok: false, expected: ["OR"], message }.
 */
export const checkZipState = (zip, state) => {
  const states = statesForZip(zip);
  const st = String(state || "").toUpperCase();
  if (!states || !st || states.includes(st)) return { ok: true };
  const list = states.length === 1 ? states[0] : states.slice(0, -1).join(", ") + " or " + states[states.length - 1];
  return { ok: false, expected: states, message: `ZIP ${String(zip).trim().slice(0, 5)} is in ${list}, not ${st}. Check the ZIP code and the state.` };
};
