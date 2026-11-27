import { loadModule } from './screen-harness.mjs';

export function createAuth(initialSession) {
  const hooks = [];
  let index = 0;
  const react = {
    createContext: () => ({ Provider: 'AuthProvider' }),
    createElement: (type, props) => ({ type, props }),
    useState(initial) {
      const current = index++;
      if (!(current in hooks)) hooks[current] = initial;
      return [hooks[current], next => { hooks[current] = typeof next === 'function' ? next(hooks[current]) : next; }];
    },
    useRef(initial) {
      const current = index++;
      return hooks[current] ??= { current: initial };
    },
    useCallback(callback, dependencies) {
      const current = index++;
      const previous = hooks[current];
      if (!previous || dependencies.some((value, i) => !Object.is(value, previous.dependencies[i]))) {
        hooks[current] = { callback, dependencies };
      }
      return hooks[current].callback;
    },
  };
  const { AuthProvider } = loadModule('../src/context/AuthContext.tsx', { react });
  const value = () => {
    index = 0;
    return AuthProvider({ children: null }).props.value;
  };
  if (initialSession) value().signIn(initialSession);
  return { value };
}
