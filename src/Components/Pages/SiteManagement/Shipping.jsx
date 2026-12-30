/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import React from "react";
import PolicyDocumentEditor from "../../Shared/ui/PolicyDocumentEditor";

const ShippingPolicy = () => (
  <PolicyDocumentEditor
    type="shipping"
    title="Shipping Policy"
    subtitle="Manage dispatch timelines, delivery zones, shipping charges, and support contacts."
    documentLabel="Shipping Policy"
  />
);

export default ShippingPolicy;
