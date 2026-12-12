import { useCallback, useEffect, useRef, useState } from 'react';
import { gql } from './gql';

/** Tiny data hook: { data, error, loading, refetch, setData }. Ignores out-of-order responses. */
export function useQuery(query, variables, { skip = false } = {}) {
  const [state, setState] = useState({ data: null, error: null, loading: !skip });
  const varsKey = JSON.stringify(variables ?? {});
  const latest = useRef(0);

  const refetch = useCallback(async ({ silent = false } = {}) => {
    const id = (latest.current += 1);
    if (!silent) setState((s) => ({ ...s, loading: true }));
    try {
      const data = await gql(query, JSON.parse(varsKey));
      if (id === latest.current) setState({ data, error: null, loading: false });
      return data;
    } catch (error) {
      if (id === latest.current) setState((s) => ({ ...s, error, loading: false }));
      return null;
    }
  }, [query, varsKey]);

  useEffect(() => { if (!skip) refetch(); }, [refetch, skip]);
  const setData = useCallback((fn) => setState((s) => ({ ...s, data: typeof fn === 'function' ? fn(s.data) : fn })), []);
  return { ...state, refetch, setData };
}

/** Calls fn at most once per `ms` burst (e.g. many seat changes -> one refetch). */
export function useDebounced(fn, ms = 600) {
  const t = useRef(null);
  const ref = useRef(fn);
  useEffect(() => { ref.current = fn; }, [fn]);
  useEffect(() => () => clearTimeout(t.current), []);
  return useCallback((...args) => { clearTimeout(t.current); t.current = setTimeout(() => ref.current(...args), ms); }, [ms]);
}
