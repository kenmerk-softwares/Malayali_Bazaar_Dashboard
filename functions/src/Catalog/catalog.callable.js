/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

import {FieldValue} from "firebase-admin/firestore";
import Joi from "joi";
import {callableWrapper} from "../../shared/callable.wrapper.js";
import {db} from "../../shared/config.js";
import {requireActiveAdmin, fail} from "../../shared/utils.js";
import {
  getProductTypeImpact,
  getCategoryImpact,
  getSubCategoryImpact,
} from "./catalog.impact.js";

const categories = db.collection("category");
const subCategories = db.collection("subCategory");
const brands = db.collection("brand");
const productTypes = db.collection("productTypes");
const banners = db.collection("banners");
const sections = db.collection("sections");
const schemes = db.collection("schemes");
const promocodes = db.collection("promocodes");

// Common helpers
const validate = (schema, data) => {
  const {error, value} = schema.validate(data, {
    abortEarly: false,
    stripUnknown: true,
  });

  if (error) {
    return {
      success: false,
      message: error.details.map((item) => item.message).join(", "),
    };
  }

  return {success: true, data: value};
};

const getFields = (req) => req.data?.fields || req.data || {};

const getAction = (req) => req.data?.action;

const commonNameSchema = Joi.string().trim().min(1).max(150);

const handleBatchReorder = async (collectionRef, fields, label) => {
  const rawItems = Array.isArray(fields.orders) ? fields.orders : [];
  if (rawItems.length === 0) {
    return {
      success: false,
      message: `orders array is required for reordering ${label}.`,
    };
  }

  const batch = db.batch();
  for (const item of rawItems) {
    const targetId = String(item?.id || "").trim();
    const nextOrder = Number(item?.order);
    if (!targetId || !Number.isInteger(nextOrder) || nextOrder < 0) {
      return {
        success: false,
        message: "Each reorder entry must include valid id and order.",
      };
    }
    batch.update(collectionRef.doc(targetId), {
      order: nextOrder,
      updatedAt: FieldValue.serverTimestamp(),
    });
  }

  await batch.commit();
  return {
    success: true,
    message: `${label} order updated successfully.`,
  };
};

const commitCatalogBatchRecords = async (records) => {
  const chunkSize = 400;
  for (let i = 0; i < records.length; i += chunkSize) {
    const batch = db.batch();
    const chunk = records.slice(i, i + chunkSize);
    chunk.forEach(({ref, data}) => {
      batch.set(ref, data);
    });
    await batch.commit();
  }
};

// =====================================================
// 1. CATEGORY MANAGEMENT
// =====================================================

const categorySchema = Joi.object({
  categoryId: Joi.string().optional(),
  categoryName: commonNameSchema.required(),
  image: Joi.string().allow("", null).default(""),
  status: Joi.boolean().default(true),
  order: Joi.number().integer().min(0).optional(),
  subCategory: Joi.array()
      .items(Joi.object({
        id: Joi.string().allow("").optional(),
        subCategoryName: commonNameSchema.required(),
        status: Joi.boolean().default(true),
        order: Joi.number().integer().min(0).optional(),
      })).default([]),
});

export const manageCategory = callableWrapper(async (req) => {
  try {
    await requireActiveAdmin(req);
    const action = getAction(req);
    const fields = getFields(req);
    if (action === "list") {
      const [catSnapshot, subSnapshot] = await Promise.all([
        categories.orderBy("createdAt", "desc").get(),
        subCategories.get(),
      ]);

      const subByCat = new Map();
      subSnapshot.docs.forEach((doc) => {
        const d = doc.data();
        const catId = d.categoryId;
        if (!catId) return;
        const list = subByCat.get(catId) || [];
        list.push({id: doc.id, ...d});
        subByCat.set(catId, list);
      });

      return {
        success: true,
        data: catSnapshot.docs.map((doc) => {
          const d = doc.data();
          const linkedSubs = subByCat.get(doc.id) || [];
          const sortedSubs = [...linkedSubs].sort(
              (a, b) =>
                Number(a.order ?? Number.MAX_SAFE_INTEGER) -
                Number(b.order ?? Number.MAX_SAFE_INTEGER),
          );
          return {
            id: doc.id,
            ...d,
            subCategory: sortedSubs,
          };
        }),
      };
    }
    if (action === "setDefault") {
      const result = validate(setDefaultSchemeSchema, fields);

      if (!result.success) return result;

      const {schemeId} = result.data;
      const schemeRef = schemes.doc(schemeId);

      await db.runTransaction(async (transaction) => {
        const schemeDoc = await transaction.get(schemeRef);

        if (!schemeDoc.exists) {
          throw new Error("Scheme not found");
        }

        const defaultSnapshot = await transaction.get(
            schemes.where("isDefault", "==", true),
        );

        defaultSnapshot.docs.forEach((doc) => {
          if (doc.id !== schemeId) {
            transaction.update(doc.ref, {
              isDefault: false,
              updatedAt: FieldValue.serverTimestamp(),
            });
          }
        });

        transaction.update(schemeRef, {
          isDefault: true,
          updatedAt: FieldValue.serverTimestamp(),
        });
      });

      return {
        success: true,
        message: "Default scheme updated successfully",
        schemeId,
      };
    }
    if (action === "delete") {
      const {categoryId} = fields;
      if (!categoryId) {
        return {success: false, message: "categoryId is required"};
      }
      const categoryRef = categories.doc(categoryId);
      const [categoryDoc, linkedSubsSnap] = await Promise.all([
        categoryRef.get(),
        subCategories.where("categoryId", "==", categoryId).get(),
      ]);
      if (!categoryDoc.exists) {
        return {success: false, message: "Category not found"};
      }
      const batch = db.batch();
      linkedSubsSnap.docs.forEach((doc) => {
        batch.delete(doc.ref);
      });
      batch.delete(categoryRef);
      await batch.commit();
      return {
        success: true,
        message: "Category deleted successfully",
      };
    }
    if (action === "reorder") {
      return handleBatchReorder(categories, fields, "Category");
    }
    if (action === "impact") {
      const {categoryId} = fields;
      if (!categoryId) {
        return {success: false, message: "categoryId is required"};
      }
      const impact = await getCategoryImpact({categoryId});
      return {success: true, data: impact};
    }
    if (action === "bulkUpload") {
      const items = Array.isArray(fields.items) ? fields.items : [];
      if (items.length === 0) {
        return {
          success: false,
          message: "items array is required for bulkUpload.",
        };
      }
      const [catSnap, subSnap, catCountSnap] = await Promise.all([
        categories.get(),
        subCategories.get(),
        categories.count().get(),
      ]);
      const categoryByName = new Map();
      let nextCatOrder = catCountSnap.data().count || 0;
      catSnap.docs.forEach((doc) => {
        const d = doc.data() || {};
        const key = String(d.searchKey || d.categoryName || "")
            .trim()
            .toLowerCase();
        if (key && !categoryByName.has(key)) {
          categoryByName.set(key, {id: doc.id, ...d});
        }
      });
      const subByKey = new Map();
      const subCountByCat = new Map();
      subSnap.docs.forEach((doc) => {
        const d = doc.data() || {};
        const catId = String(d.categoryId || "").trim();
        const key = String(d.searchKey || d.subCategoryName || "")
            .trim()
            .toLowerCase();
        if (catId && key) {
          subByKey.set(`${catId}::${key}`, {id: doc.id, ...d});
        }
        if (catId) {
          subCountByCat.set(catId, (subCountByCat.get(catId) || 0) + 1);
        }
      });

      const records = [];
      const failedItems = [];
      let insertedCategories = 0;
      let insertedSubCategories = 0;

      for (let i = 0; i < items.length; i += 1) {
        const raw = items[i] || {};
        const catName = String(raw.categoryName || "").trim();
        const subName = String(raw.subCategoryName || "").trim();
        if (!catName || catName.length > 150) {
          failedItems.push({
            rowIndex: i,
            reason: "Valid Category Name (1-150 chars) is required.",
          });
          continue;
        }
        if (subName.length > 150) {
          failedItems.push({
            rowIndex: i,
            reason: "Subcategory Name must be at most 150 characters.",
          });
          continue;
        }

        const catKey = catName.toLowerCase();
        let catEntry = categoryByName.get(catKey);
        let createdCatThisRow = false;

        if (!catEntry) {
          const catRef = categories.doc();
          const hasValidOrder =
            raw.order !== undefined &&
            raw.order !== "" &&
            Number.isInteger(Number(raw.order));
          const parsedOrder = hasValidOrder ?
            Number(raw.order) :
            ++nextCatOrder;
          const catData = {
            categoryName: catName,
            image: String(raw.image || "").trim(),
            status: raw.status === undefined ? true : Boolean(raw.status),
            order: parsedOrder,
            searchKey: catKey,
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          };
          catEntry = {id: catRef.id, ...catData};
          categoryByName.set(catKey, catEntry);
          records.push({ref: catRef, data: catData});
          insertedCategories += 1;
          createdCatThisRow = true;
        }

        if (subName) {
          const subKey = `${catEntry.id}::${subName.toLowerCase()}`;
          if (subByKey.has(subKey)) {
            const parentName = catEntry.categoryName || catName;
            failedItems.push({
              rowIndex: i,
              reason:
                `Subcategory "${subName}" already exists under ` +
                `"${parentName}".`,
            });
            continue;
          }
          const subRef = subCategories.doc();
          let currentSubCount = subCountByCat.get(catEntry.id);
          if (currentSubCount === undefined) {
            const subCountSnap = await subCategories
                .where("categoryId", "==", catEntry.id)
                .count()
                .get();
            currentSubCount = subCountSnap.data().count || 0;
          }
          const nextSubOrder = currentSubCount + 1;
          subCountByCat.set(catEntry.id, nextSubOrder);
          const subData = {
            categoryId: catEntry.id,
            subCategoryName: subName,
            status: raw.status === undefined ? true : Boolean(raw.status),
            order: nextSubOrder,
            searchKey: subName.toLowerCase(),
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          };
          subByKey.set(subKey, {id: subRef.id, ...subData});
          records.push({ref: subRef, data: subData});
          insertedSubCategories += 1;
        } else if (!createdCatThisRow) {
          failedItems.push({
            rowIndex: i,
            reason: `Category "${catName}" already exists.`,
          });
        }
      }

      await commitCatalogBatchRecords(records);
      return {
        success: true,
        insertedCount: insertedCategories + insertedSubCategories,
        insertedCategories,
        insertedSubCategories,
        failedCount: failedItems.length,
        failedItems,
        message:
          `Uploaded ${insertedCategories} category(s) and ` +
          `${insertedSubCategories} subcategory(s). ` +
          `${failedItems.length} failed.`,
      };
    }
    if (!["add", "update"].includes(action)) {
      return {success: false, message: "Invalid category action"};
    }
    const result = validate(categorySchema, fields);
    if (!result.success) return result;
    const {
      categoryName,
      image,
      status = true,
      order,
      subCategory,
    } = result.data;
    const isUpdate = action === "update";

    const categoryRef = isUpdate?
    categories.doc(fields.categoryId || ""): categories.doc();

    if (isUpdate && !fields.categoryId) {
      return {success: false, message: "categoryId is required"};
    }
    const [existingDoc, existingSubsSnap] = isUpdate ?
      await Promise.all([
        categoryRef.get(),
        subCategories.where("categoryId", "==", categoryRef.id).get(),
      ]) :
      [null, null];
    if (isUpdate && !existingDoc.exists) {
      return {success: false, message: "Category not found"};
    }
    const oldSubDocs = existingSubsSnap ? existingSubsSnap.docs : [];
    const oldIds = new Set(oldSubDocs.map((doc) => doc.id));
    const retainedIds = new Set();
    const batch = db.batch();

    for (let idx = 0; idx < subCategory.length; idx++) {
      const item = subCategory[idx];
      const subRef =
        item.id && oldIds.has(item.id)?
           subCategories.doc(item.id): subCategories.doc();

      const subStatus = item.status !== undefined ? Boolean(item.status) : true;
      const subOrder = item.order !== undefined ?
        Number(item.order) :
        idx + 1;
      retainedIds.add(subRef.id);

      batch.set(
          subRef,
          {
            categoryId: categoryRef.id,
            subCategoryName: item.subCategoryName,
            status: subStatus,
            order: subOrder,
            searchKey: item.subCategoryName.toLowerCase(),
            updatedAt: FieldValue.serverTimestamp(),
            ...(item.id && oldIds.has(item.id)?
            {}: {createdAt: FieldValue.serverTimestamp()}),
          },
          {merge: true},
      );
    }
    if (isUpdate) {
      oldSubDocs.forEach((doc) => {
        if (!retainedIds.has(doc.id)) {
          batch.delete(doc.ref);
        }
      });
    }

    let nextCategoryOrder = order;
    if (!isUpdate && nextCategoryOrder === undefined) {
      const existingCats = await categories.get();
      nextCategoryOrder = existingCats.docs.reduce(
          (max, doc) => Math.max(max, Number(doc.data().order || 0)),
          0,
      ) + 1;
    }

    batch.set(
        categoryRef,
        {
          categoryName,
          image: image || "",
          status: Boolean(status),
          ...(nextCategoryOrder !== undefined ?
            {order: nextCategoryOrder} :
            {}),
          ...(isUpdate ? {subCategory: FieldValue.delete()} : {}),
          searchKey: categoryName.toLowerCase(),
          updatedAt: FieldValue.serverTimestamp(),
          ...(isUpdate?
          {}: {createdAt: FieldValue.serverTimestamp()}),
        },
        {merge: true},
    );
    await batch.commit();
    return {
      success: true,
      categoryId: categoryRef.id,
      message: isUpdate?
      "Category updated successfully": "Category added successfully",
    };
  } catch (error) {
    return fail(error, "Category operation failed");
  }
});

// =====================================================
// 2. SUBCATEGORY MANAGEMENT
// =====================================================

const subCategorySchema = Joi.object({
  categoryId: Joi.string().required(),
  subCategoryId: Joi.string().optional(),
  subCategoryName: commonNameSchema.required(),
  status: Joi.boolean().default(true),
  order: Joi.number().integer().min(0).optional(),
});

export const manageSubCategory = callableWrapper(async (req) => {
  try {
    await requireActiveAdmin(req);

    const action = getAction(req);
    const fields = getFields(req);

    // LIST
    if (action === "list") {
      let query = subCategories.orderBy("createdAt", "desc");

      if (fields.categoryId) {
        query = subCategories.where(
            "categoryId",
            "==",
            fields.categoryId,
        );
      }

      const snapshot = await query.get();
      return {
        success: true,
        data: snapshot.docs.map((doc) => ({
          id: doc.id,
          ...doc.data(),
        })),
      };
    }

    if (action === "reorder") {
      return handleBatchReorder(subCategories, fields, "Subcategory");
    }
    if (action === "impact") {
      const {subCategoryId} = fields;
      if (!subCategoryId) {
        return {success: false, message: "subCategoryId is required"};
      }
      const impact = await getSubCategoryImpact({subCategoryId});
      return {success: true, data: impact};
    }
    if (!["add", "update", "delete"].includes(action)) {
      return {success: false, message: "Invalid subcategory action"};
    }

    if (action === "setDefault") {
      const result = validate(setDefaultSchemeSchema, fields);

      if (!result.success) return result;

      const {schemeId} = result.data;
      const schemeRef = schemes.doc(schemeId);

      await db.runTransaction(async (transaction) => {
        const schemeDoc = await transaction.get(schemeRef);

        if (!schemeDoc.exists) {
          throw new Error("Scheme not found");
        }

        const defaultSnapshot = await transaction.get(
            schemes.where("isDefault", "==", true),
        );

        defaultSnapshot.docs.forEach((doc) => {
          if (doc.id !== schemeId) {
            transaction.update(doc.ref, {
              isDefault: false,
              updatedAt: FieldValue.serverTimestamp(),
            });
          }
        });

        transaction.update(schemeRef, {
          isDefault: true,
          updatedAt: FieldValue.serverTimestamp(),
        });
      });

      return {
        success: true,
        message: "Default scheme updated successfully",
        schemeId,
      };
    }
    if (action === "delete") {
      const {categoryId, subCategoryId} = fields;

      if (!categoryId || !subCategoryId) {
        return {
          success: false,
          message: "categoryId and subCategoryId are required",
        };
      }

      const categoryRef = categories.doc(categoryId);
      const subRef = subCategories.doc(subCategoryId);

      const [categoryDoc, subDoc] = await Promise.all([
        categoryRef.get(),
        subRef.get(),
      ]);

      if (!categoryDoc.exists) {
        return {success: false, message: "Category not found"};
      }

      if (!subDoc.exists || subDoc.data().categoryId !== categoryId) {
        return {success: false, message: "Subcategory not found"};
      }

      await subRef.delete();
      return {
        success: true,
        message: "Subcategory deleted successfully",
      };
    }

    const result = validate(subCategorySchema, fields);

    if (!result.success) return result;

    const {
      categoryId,
      subCategoryId,
      subCategoryName,
      status = true,
      order,
    } = result.data;
    const categoryRef = categories.doc(categoryId);
    const categoryDoc = await categoryRef.get();

    if (!categoryDoc.exists) {
      return {success: false, message: "Category not found"};
    }

    let subRef;

    if (action === "update") {
      if (!subCategoryId) {
        return {success: false, message: "subCategoryId is required"};
      }

      subRef = subCategories.doc(subCategoryId);
      const subDoc = await subRef.get();

      if (!subDoc.exists || subDoc.data().categoryId !== categoryId) {
        return {success: false, message: "Subcategory not found"};
      }

      await subRef.update({
        subCategoryName,
        status: Boolean(status),
        ...(order !== undefined ? {order} : {}),
        searchKey: subCategoryName.toLowerCase(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    } else {
      subRef = subCategories.doc();
      let nextOrder = order;
      if (nextOrder === undefined) {
        const existingSubs = await subCategories
            .where("categoryId", "==", categoryId)
            .get();
        nextOrder = existingSubs.docs.reduce(
            (max, doc) => Math.max(max, Number(doc.data().order || 0)),
            0,
        ) + 1;
      }

      await subRef.set({
        categoryId,
        subCategoryName,
        status: Boolean(status),
        order: nextOrder,
        searchKey: subCategoryName.toLowerCase(),
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    return {
      success: true,
      subCategoryId: subRef.id,
      message:
        action === "update"?
           "Subcategory updated successfully":"Subcategory added successfully",
    };
  } catch (error) {
    return fail(error, "Subcategory operation failed");
  }
});

// =====================================================
// 3. BRAND MANAGEMENT
// =====================================================

const brandSchema = Joi.object({
  brandId: Joi.string().optional(),
  brandName: commonNameSchema.required(),
  image: Joi.string().allow("", null).default(""),
  status: Joi.boolean().default(true),
  order: Joi.number().integer().min(0).optional(),
});

export const manageBrand = callableWrapper(async (req) => {
  try {
    await requireActiveAdmin(req);

    const action = getAction(req);
    const fields = getFields(req);
    if (action === "list") {
      const snapshot = await brands.orderBy("createdAt", "desc").get();

      return {
        success: true,
        data: snapshot.docs.map((doc) => ({
          id: doc.id,
          ...doc.data(),
        })),
      };
    }
    if (action === "setDefault") {
      const result = validate(setDefaultSchemeSchema, fields);

      if (!result.success) return result;

      const {schemeId} = result.data;
      const schemeRef = schemes.doc(schemeId);

      await db.runTransaction(async (transaction) => {
        const schemeDoc = await transaction.get(schemeRef);

        if (!schemeDoc.exists) {
          throw new Error("Scheme not found");
        }

        const defaultSnapshot = await transaction.get(
            schemes.where("isDefault", "==", true),
        );

        defaultSnapshot.docs.forEach((doc) => {
          if (doc.id !== schemeId) {
            transaction.update(doc.ref, {
              isDefault: false,
              updatedAt: FieldValue.serverTimestamp(),
            });
          }
        });

        transaction.update(schemeRef, {
          isDefault: true,
          updatedAt: FieldValue.serverTimestamp(),
        });
      });

      return {
        success: true,
        message: "Default scheme updated successfully",
        schemeId,
      };
    }
    if (action === "delete") {
      const {brandId} = fields;

      if (!brandId) {
        return {success: false, message: "brandId is required"};
      }
      const brandRef = brands.doc(brandId);
      const brandDoc = await brandRef.get();

      if (!brandDoc.exists) {
        return {success: false, message: "Brand not found"};
      }

      await brandRef.delete();

      return {success: true, message: "Brand deleted successfully"};
    }

    if (action === "reorder") {
      return handleBatchReorder(brands, fields, "Brand");
    }

    if (action === "bulkUpload") {
      const items = Array.isArray(fields.items) ? fields.items : [];
      if (items.length === 0) {
        return {
          success: false,
          message: "items array is required for bulkUpload.",
        };
      }
      const [brandSnap, brandCountSnap] = await Promise.all([
        brands.get(),
        brands.count().get(),
      ]);
      const brandByName = new Map();
      let nextOrder = brandCountSnap.data().count || 0;
      brandSnap.docs.forEach((doc) => {
        const d = doc.data() || {};
        const key = String(d.searchKey || d.brandName || "")
            .trim()
            .toLowerCase();
        if (key && !brandByName.has(key)) {
          brandByName.set(key, {id: doc.id, ...d});
        }
      });

      const records = [];
      const failedItems = [];
      for (let i = 0; i < items.length; i += 1) {
        const raw = items[i] || {};
        const name = String(raw.brandName || "").trim();
        if (!name || name.length > 150) {
          failedItems.push({
            rowIndex: i,
            reason: "Valid Brand Name (1-150 chars) is required.",
          });
          continue;
        }
        const key = name.toLowerCase();
        if (brandByName.has(key)) {
          failedItems.push({
            rowIndex: i,
            reason: `Brand "${name}" already exists.`,
          });
          continue;
        }
        const ref = brands.doc();
        const hasValidOrder =
          raw.order !== undefined &&
          raw.order !== "" &&
          Number.isInteger(Number(raw.order));
        const parsedOrder = hasValidOrder ?
          Number(raw.order) :
          ++nextOrder;
        const data = {
          brandName: name,
          image: String(raw.image || "").trim(),
          status: raw.status === undefined ? true : Boolean(raw.status),
          order: parsedOrder,
          searchKey: key,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        };
        brandByName.set(key, {id: ref.id, ...data});
        records.push({ref, data});
      }

      await commitCatalogBatchRecords(records);
      return {
        success: true,
        insertedCount: records.length,
        failedCount: failedItems.length,
        failedItems,
        message:
          `Uploaded ${records.length} brand(s). ` +
          `${failedItems.length} failed.`,
      };
    }

    if (!["add", "update"].includes(action)) {
      return {success: false, message: "Invalid brand action"};
    }

    const result = validate(brandSchema, fields);

    if (!result.success) return result;

    const {brandName, image, status = true, order} = result.data;
    const isUpdate = action === "update";

    if (isUpdate && !fields.brandId) {
      return {success: false, message: "brandId is required"};
    }

    const brandRef = isUpdate?
       brands.doc(fields.brandId): brands.doc();

    if (isUpdate) {
      const existing = await brandRef.get();

      if (!existing.exists) {
        return {success: false, message: "Brand not found"};
      }
    }

    let nextBrandOrder = order;
    if (!isUpdate && nextBrandOrder === undefined) {
      const existingBrands = await brands.get();
      nextBrandOrder = existingBrands.docs.reduce(
          (max, doc) => Math.max(max, Number(doc.data().order || 0)),
          0,
      ) + 1;
    }

    await brandRef.set(
        {
          brandName,
          image: image || "",
          status: Boolean(status),
          ...(nextBrandOrder !== undefined ? {order: nextBrandOrder} : {}),
          searchKey: brandName.toLowerCase(),
          updatedAt: FieldValue.serverTimestamp(),
          ...(isUpdate? {}:
            {createdAt: FieldValue.serverTimestamp()}),
        },
        {merge: true},
    );

    return {
      success: true,
      brandId: brandRef.id,
      message: isUpdate?
         "Brand updated successfully": "Brand added successfully",
    };
  } catch (error) {
    return fail(error, "Brand operation failed");
  }
});

// =====================================================
// 3. PRODUCT TYPE MANAGEMENT
// =====================================================

const productTypeSchema = Joi.object({
  productTypeId: Joi.string().optional(),
  productTypeName: commonNameSchema.required(),
  status: Joi.boolean().default(true),
  order: Joi.number().integer().min(0).optional(),
});

export const manageProductType = callableWrapper(async (req) => {
  try {
    await requireActiveAdmin(req);
    const action = getAction(req);
    const fields = getFields(req);

    // =====================================================
    // LIST PRODUCT TYPES
    // =====================================================
    if (action === "list") {
      let query = productTypes.orderBy("createdAt", "desc");
      if (fields.productTypeId) {
        query = productTypes.where("productTypeId", "==", fields.productTypeId);
      }
      const snapshot = await query.get();
      return {
        success: true,
        data: snapshot.docs.map((doc) => ({
          id: doc.id,
          ...doc.data(),
        })),
      };
    }
    if (action === "reorder") {
      return handleBatchReorder(productTypes, fields, "Product type");
    }
    if (action === "impact") {
      const {productTypeId, productTypeName} = fields;
      if (!productTypeId && !productTypeName) {
        return {
          success: false,
          message: "productTypeId or productTypeName is required",
        };
      }
      const impact = await getProductTypeImpact({
        productTypeId,
        productTypeName,
      });
      return {success: true, data: impact};
    }
    if (action === "bulkUpload") {
      const items = Array.isArray(fields.items) ? fields.items : [];
      if (items.length === 0) {
        return {
          success: false,
          message: "items array is required for bulkUpload.",
        };
      }
      const [ptSnap, ptCountSnap] = await Promise.all([
        productTypes.get(),
        productTypes.count().get(),
      ]);
      const ptByName = new Map();
      let nextOrder = ptCountSnap.data().count || 0;
      ptSnap.docs.forEach((doc) => {
        const d = doc.data() || {};
        const key = String(d.searchKey || d.productTypeName || "")
            .trim()
            .toLowerCase();
        if (key && !ptByName.has(key)) {
          ptByName.set(key, {id: doc.id, ...d});
        }
      });

      const records = [];
      const failedItems = [];
      for (let i = 0; i < items.length; i += 1) {
        const raw = items[i] || {};
        const name = String(raw.productTypeName || "").trim();
        if (!name || name.length > 150) {
          failedItems.push({
            rowIndex: i,
            reason: "Valid Product Type Name (1-150 chars) is required.",
          });
          continue;
        }
        const key = name.toLowerCase();
        if (ptByName.has(key)) {
          failedItems.push({
            rowIndex: i,
            reason: `Product type "${name}" already exists.`,
          });
          continue;
        }
        const ref = productTypes.doc();
        const hasValidOrder =
          raw.order !== undefined &&
          raw.order !== "" &&
          Number.isInteger(Number(raw.order));
        const parsedOrder = hasValidOrder ?
          Number(raw.order) :
          ++nextOrder;
        const data = {
          productTypeName: name,
          status: raw.status === undefined ? true : Boolean(raw.status),
          order: parsedOrder,
          searchKey: key,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        };
        ptByName.set(key, {id: ref.id, ...data});
        records.push({ref, data});
      }

      await commitCatalogBatchRecords(records);
      return {
        success: true,
        insertedCount: records.length,
        failedCount: failedItems.length,
        failedItems,
        message:
          `Uploaded ${records.length} product type(s). ` +
          `${failedItems.length} failed.`,
      };
    }
    if (!["add", "update", "delete"].includes(action)) {
      return {
        success: false,
        message: "Invalid product type action",
      };
    }

    // =====================================================
    // DELETE PRODUCT TYPE
    // =====================================================
    if (action === "setDefault") {
      const result = validate(setDefaultSchemeSchema, fields);

      if (!result.success) return result;

      const {schemeId} = result.data;
      const schemeRef = schemes.doc(schemeId);

      await db.runTransaction(async (transaction) => {
        const schemeDoc = await transaction.get(schemeRef);

        if (!schemeDoc.exists) {
          throw new Error("Scheme not found");
        }

        const defaultSnapshot = await transaction.get(
            schemes.where("isDefault", "==", true),
        );

        defaultSnapshot.docs.forEach((doc) => {
          if (doc.id !== schemeId) {
            transaction.update(doc.ref, {
              isDefault: false,
              updatedAt: FieldValue.serverTimestamp(),
            });
          }
        });

        transaction.update(schemeRef, {
          isDefault: true,
          updatedAt: FieldValue.serverTimestamp(),
        });
      });

      return {
        success: true,
        message: "Default scheme updated successfully",
        schemeId,
      };
    }
    if (action === "delete") {
      const {productTypeId} = fields;

      if (!productTypeId) {
        return {
          success: false,
          message: "productTypeId is required",
        };
      }

      const productTypeRef = productTypes.doc(productTypeId);
      const productTypeDoc = await productTypeRef.get();

      if (!productTypeDoc.exists) {
        return {
          success: false,
          message: "Product type not found",
        };
      }
      await productTypeRef.delete();

      return {
        success: true,
        productTypeId,
        message: "Product type deleted successfully",
      };
    }

    // =====================================================
    // VALIDATE ADD / UPDATE DATAmainBanner
    // =====================================================
    const result = validate(productTypeSchema, fields);
    if (!result.success) {
      return result;
    }
    const {
      productTypeId,
      productTypeName,
      status = true,
      order,
    } = result.data;
    const searchKey = productTypeName.trim().toLowerCase();

    const duplicateSnapshot = await productTypes
        .where("searchKey", "==", searchKey).get();

    const duplicate = duplicateSnapshot.docs.find(
        (doc) => doc.id !== productTypeId,
    );

    if (duplicate) {
      return {
        success: false,
        message: "Product type name already exists",
      };
    }

    // =====================================================
    // UPDATE PRODUCT TYPE
    // =====================================================
    if (action === "update") {
      if (!productTypeId) {
        return {
          success: false,
          message: "productTypeId is required for update",
        };
      }

      const productTypeRef = productTypes.doc(productTypeId);
      const productTypeDoc = await productTypeRef.get();

      if (!productTypeDoc.exists) {
        return {
          success: false,
          message: "Product type not found",
        };
      }

      await productTypeRef.update({
        productTypeName: productTypeName.trim(),
        status: Boolean(status),
        ...(order !== undefined ? {order} : {}),
        searchKey,
        updatedAt: FieldValue.serverTimestamp(),
      });

      return {
        success: true,
        productTypeId,
        message: "Product type updated successfully",
      };
    }

    // =====================================================
    // ADD PRODUCT TYPE
    // =====================================================
    if (action === "add") {
      const productTypeRef = productTypes.doc();
      let nextTypeOrder = order;
      if (nextTypeOrder === undefined) {
        const existingTypes = await productTypes.get();
        nextTypeOrder = existingTypes.docs.reduce(
            (max, doc) => Math.max(max, Number(doc.data().order || 0)),
            0,
        ) + 1;
      }

      await productTypeRef.set({
        productTypeId: productTypeRef.id,
        productTypeName: productTypeName.trim(),
        status: Boolean(status),
        order: nextTypeOrder,
        searchKey,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      return {
        success: true,
        productTypeId: productTypeRef.id,
        message: "Product type added successfully",
      };
    }

    return {
      success: false,
      message: "Invalid product type action",
    };
  } catch (error) {
    return fail(error, "Product type operation failed");
  }
});


// =====================================================
// 1. BANNER MANAGEMENT
// =====================================================

const bannerSchema = Joi.object({
  bannerId: Joi.string().trim().optional(),
  title: Joi.string().trim().allow("").optional(),
  subtitle: Joi.string().trim().allow("").optional(),
  date: Joi.string().trim().allow("").optional(),
  linkText: Joi.string().trim().allow("").optional(),
  link: Joi.string().trim().allow("").optional(),
  type: Joi.string().trim().allow("").optional(),
  platform: Joi.string()
      .trim()
      .valid("website", "app")
      .allow("")
      .optional(),
  order: Joi.number().integer().min(1).optional(),
  whatsappNo: Joi.string().trim().allow("").optional(),
  whatsappMessage: Joi.string().trim().allow("").optional(),
  bannerSection: Joi.string().trim().allow("", null).optional(),
  status: Joi.boolean().optional(),
  image: Joi.string().allow("", null).optional(),
}).unknown(false);

export const manageBanner = callableWrapper(async (req) => {
  try {
    await requireActiveAdmin(req);

    const action = getAction(req);
    const fields = getFields(req);

    // -------------------------------------------------
    // LIST BANNERS
    // -------------------------------------------------
    if (action === "list") {
      const snapshot = await banners
          .orderBy("createdAt", "desc")
          .get();

      return {
        success: true,
        data: snapshot.docs.map((doc) => ({
          bannerId: doc.id,
          ...doc.data(),
        })),
      };
    }

    // -------------------------------------------------
    // REORDER BANNERS
    // -------------------------------------------------
    if (action === "reorder") {
      return handleBatchReorder(banners, fields, "Banner");
    }

    // -------------------------------------------------
    // DELETE BANNER
    // -------------------------------------------------
    if (action === "setDefault") {
      const result = validate(setDefaultSchemeSchema, fields);

      if (!result.success) return result;

      const {schemeId} = result.data;
      const schemeRef = schemes.doc(schemeId);

      await db.runTransaction(async (transaction) => {
        const schemeDoc = await transaction.get(schemeRef);

        if (!schemeDoc.exists) {
          throw new Error("Scheme not found");
        }

        const defaultSnapshot = await transaction.get(
            schemes.where("isDefault", "==", true),
        );

        defaultSnapshot.docs.forEach((doc) => {
          if (doc.id !== schemeId) {
            transaction.update(doc.ref, {
              isDefault: false,
              updatedAt: FieldValue.serverTimestamp(),
            });
          }
        });

        transaction.update(schemeRef, {
          isDefault: true,
          updatedAt: FieldValue.serverTimestamp(),
        });
      });

      return {
        success: true,
        message: "Default scheme updated successfully",
        schemeId,
      };
    }
    if (action === "delete") {
      const {error} = Joi.object({
        bannerId: Joi.string().trim().required(),
      }).validate(
          {bannerId: fields.bannerId},
          {abortEarly: true},
      );

      if (error) {
        return {
          success: false,
          message: "Valid bannerId is required",
        };
      }
      const bannerRef = banners.doc(fields.bannerId);
      const bannerDoc = await bannerRef.get();

      if (!bannerDoc.exists) {
        return {
          success: false,
          message: "Banner not found",
        };
      }
      await bannerRef.delete();
      return {
        success: true,
        bannerId: bannerRef.id,
        message: "Banner deleted successfully",
      };
    }

    // -------------------------------------------------
    // ADD / UPDATE
    // -------------------------------------------------
    if (!["add", "update"].includes(action)) {
      return {
        success: false,
        message: "Invalid banner action",
      };
    }

    if (action === "update" && !fields.bannerId) {
      return {
        success: false,
        message: "bannerId is required for update",
      };
    }

    const result = validate(bannerSchema, fields);

    if (!result.success) {
      return result;
    }
    const {
      bannerId,
      title,
      subtitle,
      date,
      linkText,
      link,
      type,
      platform,
      order,
      whatsappNo,
      whatsappMessage,
      bannerSection,
      status,
      image,
    } = result.data;

    const isUpdate = action === "update";

    const bannerRef = isUpdate ?
      banners.doc(bannerId) :
      banners.doc();
    if (isUpdate) {
      const existingDoc = await bannerRef.get();

      if (!existingDoc.exists) {
        return {
          success: false,
          message: "Banner not found",
        };
      }
    }

    const bannerData = {
      ...(title !== undefined && {title}),
      ...(subtitle !== undefined && {subtitle}),
      ...(date !== undefined && {date}),
      ...(linkText !== undefined && {linkText}),
      ...(link !== undefined && {link}),
      ...(type !== undefined && {type}),
      ...(platform !== undefined && {platform}),
      ...(order !== undefined && {order}),
      ...(whatsappNo !== undefined && {whatsappNo}),
      ...(whatsappMessage !== undefined && {whatsappMessage}),
      ...(bannerSection !== undefined && {bannerSection}),
      ...(status !== undefined && {status}),
      ...(image !== undefined && {image}),
      updatedAt: FieldValue.serverTimestamp(),
      ...(!isUpdate && {
        createdAt: FieldValue.serverTimestamp(),
      }),
    };
    await bannerRef.set(bannerData, {merge: true});

    return {
      success: true,
      bannerId: bannerRef.id,
      message: isUpdate ?
        "Banner updated successfully" :
        "Banner added successfully",
    };
  } catch (error) {
    return fail(error, "Banner operation failed");
  }
});

// =====================================================
// 4. PROMOCODE
// =====================================================

const promocodeSchema = Joi.object({
  promoCodeId: Joi.string().allow(null, "").optional(),
  name: Joi.string().trim().required(),
  code: Joi.string().trim().required(),
  desc: Joi.string().allow("").optional(),
  discountType: Joi.string().valid("percentage", "fixed")
      .default("percentage"),
  discountValue: Joi.number().min(0).required(),
  startDate: Joi.alternatives().try(Joi.date(), Joi.string()).required(),
  expirationDate: Joi.alternatives().try(Joi.date(), Joi.string()).required(),
  minimumOrderValue: Joi.number().min(0).default(0),
  maxDiscountValue: Joi.number().min(0).allow(null, "").optional(),
  usageLimit: Joi.number().integer().min(0).default(1000),
  usagePerUser: Joi.number().integer().min(1).default(1),
  currentUsage: Joi.number().min(0).default(0),
  usageLeft: Joi.number().min(0).optional(),
  eligibleCustomers: Joi.array().items(Joi.string()).default([]),
  promocodeType: Joi.string().trim().default("common"),
  isSingleUse: Joi.boolean().default(false),
  status: Joi.boolean().default(true),
  visibility: Joi.boolean().default(true),
}).unknown(true);

export const managePromocode = callableWrapper(async (req) => {
  try {
    await requireActiveAdmin(req);
    const action = getAction(req);
    const fields = getFields(req);

    // =====================================================
    // LIST PROMOCODE
    // =====================================================
    if (action === "list") {
      let query = promocodes.orderBy("createdAt", "desc");

      const targetId = fields.promocodeId || fields.promoCodeId;
      if (targetId) {
        query = promocodes.where("promocodeId", "==", targetId);
      }

      const snapshot = await query.get();
      return {
        success: true,
        data: snapshot.docs.map((doc) => {
          const data = doc.data();
          return {
            id: doc.id,
            promoCodeId: doc.id,
            promocodeId: doc.id,
            ...data,
          };
        }),
      };
    }

    // =====================================================
    // DELETE
    // =====================================================
    if (action === "setDefault") {
      const result = validate(setDefaultSchemeSchema, fields);

      if (!result.success) return result;

      const {schemeId} = result.data;
      const schemeRef = schemes.doc(schemeId);

      await db.runTransaction(async (transaction) => {
        const schemeDoc = await transaction.get(schemeRef);

        if (!schemeDoc.exists) {
          throw new Error("Scheme not found");
        }

        const defaultSnapshot = await transaction.get(
            schemes.where("isDefault", "==", true),
        );

        defaultSnapshot.docs.forEach((doc) => {
          if (doc.id !== schemeId) {
            transaction.update(doc.ref, {
              isDefault: false,
              updatedAt: FieldValue.serverTimestamp(),
            });
          }
        });

        transaction.update(schemeRef, {
          isDefault: true,
          updatedAt: FieldValue.serverTimestamp(),
        });
      });

      return {
        success: true,
        message: "Default scheme updated successfully",
        schemeId,
      };
    }
    if (action === "delete") {
      const promocodeId = fields.promocodeId || fields.promoCodeId;

      if (!promocodeId) {
        return {
          success: false,
          message: "promocodeId is required",
        };
      }

      const promocodeRef = promocodes.doc(promocodeId);
      const promocodeDoc = await promocodeRef.get();

      if (!promocodeDoc.exists) {
        return {
          success: false,
          message: "promocode not found",
        };
      }

      await promocodeRef.delete();

      return {
        success: true,
        promocodeId,
        promoCodeId: promocodeId,
        message: "promocode deleted successfully",
      };
    }

    // =====================================================
    // VALIDATE ADD / UPDATE DATA
    // =====================================================
    const result = validate(promocodeSchema, fields);
    if (!result.success) {
      return result;
    }

    const data = result.data;
    const promocodeId = fields.promocodeId ||
      fields.promoCodeId ||
      data.promocodeId ||
      data.promoCodeId;

    const code = (data.code || "").trim().toUpperCase();
    const searchKey = code.toLowerCase();
    const duplicateSnapshot = await promocodes
        .where("code", "==", code)
        .get();

    const duplicate = duplicateSnapshot.docs.find(
        (doc) => doc.id !== promocodeId,
    );

    if (duplicate) {
      return {
        success: false,
        message: `Promo code "${code}" already exists`,
      };
    }

    const name = data.name.trim();
    const desc = (data.desc !== undefined ? data.desc : data.description) || "";
    const discountType = data.discountType || "percentage";
    const discountValue = Number(data.discountValue || 0);
    const startDate = data.startDate;
    const expirationDate = data.expirationDate;
    const minimumOrderValue = data.minimumOrderValue !== undefined ?
      Number(data.minimumOrderValue) :
      0;
    const maxDiscountValue = (data.maxDiscountValue !== undefined &&
      data.maxDiscountValue !== null &&
      data.maxDiscountValue !== "") ?
      Number(data.maxDiscountValue) :
      null;
    const usageLimit = data.usageLimit !== undefined ?
      Number(data.usageLimit) :
      1000;
    const usagePerUser = data.usagePerUser !== undefined ?
      Number(data.usagePerUser) :
      1;
    const currentUsage = data.currentUsage !== undefined ?
      Number(data.currentUsage) :
      0;
    const usageLeft = data.usageLeft !== undefined ?
      Number(data.usageLeft) :
      Math.max(usageLimit - currentUsage, 0);
    const eligibleCustomers = Array.isArray(data.eligibleCustomers) ?
      data.eligibleCustomers :
      [];
    const promocodeType = (data.promocodeType || "common").trim();
    const isSingleUse = Boolean(data.isSingleUse);
    const status = data.status !== undefined ? Boolean(data.status) : true;
    const visibility = data.visibility !== undefined ?
      Boolean(data.visibility) :
      true;

    const promoData = {
      name,
      code,
      desc,
      discountType,
      discountValue,
      startDate,
      expirationDate,
      minimumOrderValue,
      maxDiscountValue,
      usageLimit,
      usagePerUser,
      currentUsage,
      usageLeft,
      eligibleCustomers,
      promocodeType,
      isSingleUse,
      status,
      visibility,
      searchKey,
      updatedAt: FieldValue.serverTimestamp(),
    };

    // =====================================================
    // UPDATE
    // =====================================================
    if (action === "update") {
      if (!promocodeId) {
        return {
          success: false,
          message: "promocodeId is required for update",
        };
      }

      const promocodeRef = promocodes.doc(promocodeId);
      const promocodeDoc = await promocodeRef.get();

      if (!promocodeDoc.exists) {
        return {
          success: false,
          message: "promocode not found",
        };
      }

      await promocodeRef.update({
        ...promoData,
      });

      return {
        success: true,
        promocodeId,
        promoCodeId: promocodeId,
        message: "Promo code updated successfully",
      };
    }

    // =====================================================
    // ADD
    // =====================================================
    if (action === "add") {
      const promocodeRef = promocodes.doc();

      await promocodeRef.set({
        ...promoData,
        createdAt: FieldValue.serverTimestamp(),
      });

      return {
        success: true,
        promocodeId: promocodeRef.id,
        promoCodeId: promocodeRef.id,
        message: "Promo code added successfully",
      };
    }

    return {
      success: false,
      message: "Invalid promocode action",
    };
  } catch (error) {
    return fail(error, "Promo code operation failed");
  }
});

export const managePromoCode = managePromocode;
// =====================================================
// 4. SECTION MANAGEMENT
// =====================================================

const sectionSchema = Joi.object({
  sectionId: Joi.string().trim().allow("", null).optional(),

  sectionName: Joi.string().trim().required(),

  order: Joi.number().integer().required(),

  status: Joi.boolean().default(true),

  products: Joi.array()
      .items(
          Joi.object({
            id: Joi.string().trim().allow("").optional(),
            name: Joi.string().trim().required(),
            order: Joi.number().integer().min(0).optional(),
          }).unknown(false),
      )
      .optional(),
});

export const manageSection = callableWrapper(async (req) => {
  try {
    await requireActiveAdmin(req);

    const action = getAction(req);
    const fields = getFields(req);

    // =====================================================
    // LIST SECTIONS
    // =====================================================
    // LIST SECTIONS
    // =====================================================
    if (action === "list") {
      let query = sections.orderBy("order", "asc");

      if (fields.sectionId) {
        query = sections.where("sectionId", "==", fields.sectionId);
      }
      const snapshot = await query.get();
      return {
        success: true,
        data: snapshot.docs.map((doc) => ({
          id: doc.id,
          ...doc.data(),
        })),
      };
    }

    // =====================================================
    // REORDER SECTIONS (BATCH)
    // =====================================================
    if (action === "reorder") {
      let rawItems = [];
      if (Array.isArray(fields.orders)) {
        rawItems = fields.orders;
      } else if (Array.isArray(fields.sections)) {
        rawItems = fields.sections;
      }

      if (rawItems.length === 0) {
        return {
          success: false,
          message: "orders array is required for reordering sections.",
        };
      }

      const batch = db.batch();
      for (const item of rawItems) {
        const targetId = String(item?.id || item?.sectionId || "").trim();
        const nextOrder = Number(item?.order);
        if (!targetId || !Number.isInteger(nextOrder) || nextOrder < 0) {
          return {
            success: false,
            message:
              "Each reorder entry must include valid id and order.",
          };
        }
        batch.update(sections.doc(targetId), {
          order: nextOrder,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      await batch.commit();
      return {
        success: true,
        message: "Section order updated successfully.",
      };
    }

    // =====================================================
    // DELETE SECTION
    // =====================================================
    if (action === "setDefault") {
      const result = validate(setDefaultSchemeSchema, fields);

      if (!result.success) return result;

      const {schemeId} = result.data;
      const schemeRef = schemes.doc(schemeId);

      await db.runTransaction(async (transaction) => {
        const schemeDoc = await transaction.get(schemeRef);

        if (!schemeDoc.exists) {
          throw new Error("Scheme not found");
        }

        const defaultSnapshot = await transaction.get(
            schemes.where("isDefault", "==", true),
        );

        defaultSnapshot.docs.forEach((doc) => {
          if (doc.id !== schemeId) {
            transaction.update(doc.ref, {
              isDefault: false,
              updatedAt: FieldValue.serverTimestamp(),
            });
          }
        });

        transaction.update(schemeRef, {
          isDefault: true,
          updatedAt: FieldValue.serverTimestamp(),
        });
      });

      return {
        success: true,
        message: "Default scheme updated successfully",
        schemeId,
      };
    }
    if (action === "delete") {
      const {sectionId} = fields;

      if (
        typeof sectionId !== "string" ||
        !sectionId.trim()
      ) {
        return {
          success: false,
          message: "sectionId is required",
        };
      }

      const sectionRef = sections.doc(sectionId.trim());
      const sectionDoc = await sectionRef.get();

      if (!sectionDoc.exists) {
        return {
          success: false,
          message: "Section not found",
        };
      }

      await sectionRef.delete();

      return {
        success: true,
        sectionId: sectionRef.id,
        message: "Section deleted successfully",
      };
    }

    // =====================================================
    // VALIDATE ACTION
    // =====================================================
    if (action !== "add" && action !== "update") {
      return {
        success: false,
        message: "Invalid section action",
      };
    }

    // =====================================================
    // VALIDATE ADD / UPDATE DATA
    // =====================================================
    const result = validate(sectionSchema, fields);

    if (!result.success) {
      return result;
    }

    const {
      sectionId,
      sectionName,
      order,
      status,
      products,
    } = result.data;

    if (action === "update" && !sectionId) {
      return {
        success: false,
        message: "sectionId is required for update",
      };
    }

    const searchKey = sectionName.toLowerCase();

    // =====================================================
    // CHECK DUPLICATE SECTION NAME
    // =====================================================
    const duplicateSnapshot = await sections
        .where("searchKey", "==", searchKey)
        .get();

    const duplicate = duplicateSnapshot.docs.find(
        (doc) => doc.id !== sectionId,
    );

    if (duplicate) {
      return {
        success: false,
        message: "Section name already exists",
      };
    }

    // =====================================================
    // UPDATE SECTION
    // =====================================================
    if (action === "update") {
      const sectionRef = sections.doc(sectionId);
      const sectionDoc = await sectionRef.get();

      if (!sectionDoc.exists) {
        return {
          success: false,
          message: "Section not found",
        };
      }

      const updateData = {
        sectionName,
        searchKey,
        order,
        updatedAt: FieldValue.serverTimestamp(),
      };
      if (status !== undefined) {
        updateData.status = Boolean(status);
      }
      if (products !== undefined) {
        updateData.products = products;
      }
      await sectionRef.update(updateData);
      return {
        success: true,
        sectionId,
        message: "Section updated successfully",
      };
    }

    // =====================================================
    // ADD SECTION
    // =====================================================
    if (action === "add") {
      const sectionRef = sections.doc();

      await sectionRef.set({
        sectionId: sectionRef.id,
        sectionName,
        searchKey,
        order,
        status: status !== undefined ? Boolean(status) : true,
        products: products ?? [],
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      return {
        success: true,
        sectionId: sectionRef.id,
        message: "Section added successfully",
      };
    }
  } catch (error) {
    return fail(error, "Section operation failed");
  }
});

// =====================================================
// SCHEME MANAGEMENT
// =====================================================
const schemeCounter = db.collection("counters").doc("schemes");

const schemeSchema = Joi.object({
  schemeName: Joi.string().trim().required(),
  status: Joi.boolean().default(true),
  isDefault: Joi.boolean().default(false),
});

const updateSchemeSchema = Joi.object({
  schemeId: Joi.string().trim().required(),
  schemeName: Joi.string().trim().required(),
  status: Joi.boolean().default(true),
  isDefault: Joi.boolean().default(false),
});

const setDefaultSchemeSchema = Joi.object({
  schemeId: Joi.string().trim().required(),
});

const deleteSchemeSchema = Joi.object({
  schemeId: Joi.string().trim().required(),
});

export const manageScheme = callableWrapper(async (req) => {
  try {
    await requireActiveAdmin(req);

    const action = getAction(req);
    const fields = getFields(req);

    if (action === "add") {
      const result = validate(schemeSchema, fields);

      if (!result.success) return result;

      const {schemeName, status = true, isDefault = false} = result.data;

      const schemeRef = schemes.doc();

      const order = await db.runTransaction(async (transaction) => {
        const duplicateQuery = schemes.where("schemeName", "==", schemeName);

        const duplicateSnapshot = await transaction.get(duplicateQuery);

        if (!duplicateSnapshot.empty) {
          throw new Error("Scheme name already exists");
        }
        const defaultSnapshot = isDefault ?
          await transaction.get(schemes.where("isDefault", "==", true)) :
          null;
        const counterDoc = await transaction.get(schemeCounter);

        let nextOrder = 1;
        if (counterDoc.exists) {
          nextOrder = (counterDoc.data().lastOrder || 0) + 1;
        } else {
          // Initialize counter from existing schemes
          const existingSchemes = await transaction.get(schemes);

          const maxOrder = existingSchemes.docs.reduce(
              (max, doc) => Math.max(max, doc.data().order || 0),
              0,
          );

          nextOrder = maxOrder + 1;
        }
        if (defaultSnapshot && !defaultSnapshot.empty) {
          defaultSnapshot.docs.forEach((doc) => {
            transaction.update(doc.ref, {
              isDefault: false,
              updatedAt: FieldValue.serverTimestamp(),
            });
          });
        }
        transaction.set(schemeRef, {
          schemeId: schemeRef.id,
          schemeName,
          status: Boolean(status),
          isDefault: Boolean(isDefault),
          order: nextOrder,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
        transaction.set(schemeCounter, {
          lastOrder: nextOrder,
          updatedAt: FieldValue.serverTimestamp(),
        });

        return nextOrder;
      });

      return {
        success: true,
        message: "Scheme added successfully",
        schemeId: schemeRef.id,
        order,
      };
    }

    if (action === "update") {
      const result = validate(updateSchemeSchema, fields);

      if (!result.success) return result;

      const {
        schemeId,
        schemeName,
        status = true,
        isDefault = false,
      } = result.data;

      const schemeRef = schemes.doc(schemeId);

      const updateResult = await db.runTransaction(async (transaction) => {
        const schemeDoc = await transaction.get(schemeRef);

        if (!schemeDoc.exists) {
          throw new Error("Scheme not found");
        }
        const duplicateQuery = schemes.where("schemeName", "==", schemeName);

        const duplicateSnapshot = await transaction.get(duplicateQuery);

        const duplicateExists = duplicateSnapshot.docs.some(
            (doc) => doc.id !== schemeId,
        );

        if (duplicateExists) {
          throw new Error("Scheme name already exists");
        }

        const defaultSnapshot = isDefault ?
          await transaction.get(schemes.where("isDefault", "==", true)) :
          null;

        if (defaultSnapshot && !defaultSnapshot.empty) {
          defaultSnapshot.docs.forEach((doc) => {
            if (doc.id !== schemeId) {
              transaction.update(doc.ref, {
                isDefault: false,
                updatedAt: FieldValue.serverTimestamp(),
              });
            }
          });
        }

        transaction.update(schemeRef, {
          schemeName,
          status: Boolean(status),
          isDefault: Boolean(isDefault),
          updatedAt: FieldValue.serverTimestamp(),
        });

        return schemeDoc.data().order;
      });

      return {
        success: true,
        message: "Scheme updated successfully",
        schemeId,
        order: updateResult,
      };
    }
    if (action === "setDefault") {
      const result = validate(setDefaultSchemeSchema, fields);

      if (!result.success) return result;

      const {schemeId} = result.data;
      const schemeRef = schemes.doc(schemeId);

      await db.runTransaction(async (transaction) => {
        const schemeDoc = await transaction.get(schemeRef);

        if (!schemeDoc.exists) {
          throw new Error("Scheme not found");
        }

        const defaultSnapshot = await transaction.get(
            schemes.where("isDefault", "==", true),
        );

        defaultSnapshot.docs.forEach((doc) => {
          if (doc.id !== schemeId) {
            transaction.update(doc.ref, {
              isDefault: false,
              updatedAt: FieldValue.serverTimestamp(),
            });
          }
        });

        transaction.update(schemeRef, {
          isDefault: true,
          updatedAt: FieldValue.serverTimestamp(),
        });
      });

      return {
        success: true,
        message: "Default scheme updated successfully",
        schemeId,
      };
    }
    if (action === "delete") {
      const result = validate(deleteSchemeSchema, fields);

      if (!result.success) return result;

      const {schemeId} = result.data;

      const schemeRef = schemes.doc(schemeId);

      const schemeDoc = await schemeRef.get();

      if (!schemeDoc.exists) {
        return {
          success: false,
          message: "Scheme not found",
        };
      }

      await schemeRef.delete();

      return {
        success: true,
        message: "Scheme deleted successfully",
      };
    }
    if (action === "reorder") {
      return handleBatchReorder(schemes, fields, "Scheme");
    }
    if (action === "list") {
      const snapshot = await schemes.orderBy("order", "asc").get();

      const data = snapshot.docs.map((doc) => ({
        ...doc.data(),
        schemeId: doc.id,
      }));

      return {
        success: true,
        data,
      };
    }

    return {
      success: false,
      message: "Invalid scheme action",
    };
  } catch (error) {
    return fail(error, "Scheme operation failed");
  }
});
