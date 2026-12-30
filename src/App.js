/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import React from "react";
import { UserProvider } from "./Components/Shared/hooks/UserContext";
import { ToastProvider } from "./Components/Shared/hooks/ToastContext";
import { CompanyInfoProvider } from "./Components/Shared/hooks/CompanyInfoContext";
import { ConfirmProvider } from "./Components/Shared/ui/ConfirmDialog";
import AppRoutes from "./Components/Routes/Routes";

function App() {
  return (
    <ToastProvider>
      <ConfirmProvider>
        <CompanyInfoProvider>
          <UserProvider>
            <AppRoutes />
          </UserProvider>
        </CompanyInfoProvider>
      </ConfirmProvider>
    </ToastProvider>
  );
}

export default App;
