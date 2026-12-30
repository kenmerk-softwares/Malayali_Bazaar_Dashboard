/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import React from "react";
import PolicyDocumentEditor from "../../Shared/ui/PolicyDocumentEditor";

const TermsCondition = () => (
  <PolicyDocumentEditor
    type="terms"
    title="Terms & Conditions"
    subtitle="Manage store terms, order conditions, liability disclosures, and legal contact details."
    documentLabel="Terms & Conditions"
  />
);

export default TermsCondition;
