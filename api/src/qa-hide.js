// Feature 50: keep throwaway QA accounts (users.is_qa > 0) off every public surface.
// They stay visible to (1) requests that carry the X-Lotly-QA key (the e2e suite) and (2) the QA member themself.
// Such requests are also kept out of every shared cache (see handleRequest), so nothing they see can reach a visitor.

const SAFE_ID = /^[A-Za-z0-9_-]{8,64}$/;

/** A copy of env that remembers "this request may see QA data". Real requests get env back untouched. */
export const withQaView = (env, qa) => (qa ? Object.assign(Object.create(env), { QA_VIEW: true }) : env);

/** SQL fragment (starts with AND, or is empty) that drops QA sellers. `alias` is the users table alias in the query. */
export const qaHideSql = (env, alias = "u", viewerId = null) => {
  if (env && env.QA_VIEW) return "";
  const v = viewerId && SAFE_ID.test(String(viewerId)) ? String(viewerId) : null;
  return v
    ? ` AND (COALESCE(${alias}.is_qa, 0) = 0 OR ${alias}.id = '${v}')`
    : ` AND COALESCE(${alias}.is_qa, 0) = 0`;
};

/** Cache-key part so memoised pools never mix the two views. */
export const qaViewKey = (env) => (env && env.QA_VIEW ? "q" : "p");
