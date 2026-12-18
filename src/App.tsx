import { useLayoutEffect } from 'react';
import { useShowcaseStore } from '@/store/useShowcaseStore';
import Dashboard from '@/components/Dashboard';
import DevPanel from '@/components/DevPanel';

function App() {
  const uiTheme = useShowcaseStore((state) => state.uiTheme);

  useLayoutEffect(() => {
    document.documentElement.dataset.uiTheme = uiTheme;
  }, [uiTheme]);

  return (
    <>
      <Dashboard />
      <DevPanel />
    </>
  );
}

export default App;