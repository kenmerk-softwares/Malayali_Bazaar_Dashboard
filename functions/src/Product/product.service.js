/**
 * Copyright © 2026 AsianAvenue. All Rights Reserved.
 * Owned by Anoop T Sunny.
 * Proprietary and confidential. Unauthorized copying, redistribution,
 * modification, or commercial use is strictly prohibited.
 */

/* eslint-disable camelcase */
/* eslint-disable max-len */

import {FieldValue, Timestamp} from "firebase-admin/firestore";
import {db} from "../../shared/config.js";
import {
  normalizeBatches,
  addPurchaseBatch,
  consumeFifoBatches,
} from "./distributorBatch.helper.js";
import {setProductValidator} from "./product.validation.js";

const createSimilarProductEntry = (productId, productData) => ({
  productId,
  quantity: productData.quantity ?? 0,
  unit: productData.unit ?? "",
});

const assertUniqueProductIdentifiers = async (
    transaction,
    productsCollection,
    {productID, excludeIds = []},
) => {
  const excluded = new Set(excludeIds.filter(Boolean));

  if (productID) {
    const idSnap = await transaction.get(
        productsCollection.where("productId", "==", productID).limit(5),
    );
    const duplicateIdDoc = idSnap.docs.find((doc) => !excluded.has(doc.id));
    if (duplicateIdDoc) {
      throw new Error(`Product ID "${productID}" already exists.`);
    }
  }
};


const addProductService = async (data) => {
  const fields = data.fields || data;
  try {
    const counterRef = db.collection("configurations").doc("product");
    const productRef = db.collection("products").doc();

    const {
      productName,
      productSKU,
      productType,
      productTypeId,
      order,
      category,
      categoryId,
      subCategory,
      subCategoryId,
      brand,
      brandId,
      productCategory,
      schemes,
      schemeIds,
      relatedProduct,
      details,
      isActive,
      taxApplicable,
      taxPercentage,
      productVisible,
      codeLetters,
      codeNumber,
      hsnCode,
      quantity,
      unit,
      stock,
      mrp,
      offerPrice,
      distributorPrice,
      thumbnail,
      images,
      sourceProductId,
    } = fields;

    const productID = `${codeLetters}${codeNumber}`;
    const productSchemes = schemes || [];

    const productSchemeIds = schemes !== undefined ?
      productSchemes.map((scheme) => scheme.schemeId) :
      (schemeIds || []);

    const productsCollection = db.collection("products");

    const sourceProductRef = sourceProductId ?
      productsCollection.doc(sourceProductId) :
      null;

    await db.runTransaction(async (transaction) => {
      const counterDoc = await transaction.get(counterRef);

      const counterData = counterDoc.exists ?
        counterDoc.data() :
        {};

      const newCounterId = (counterData.counter || 0) + 1;

      await assertUniqueProductIdentifiers(transaction, productsCollection, {
        productID,
        productSKU,
        checkSku: !sourceProductId,
      });

      let similarProducts = [];
      const groupUpdates = [];

      if (sourceProductRef) {
        if (sourceProductId === productRef.id) {
          throw new Error("Invalid source product");
        }

        const sourceDoc = await transaction.get(sourceProductRef);

        if (!sourceDoc.exists) {
          throw new Error("Source product not found");
        }

        const sourceData = sourceDoc.data();

        const groupIds = [
          ...new Set([
            sourceProductId,
            ...(sourceData.similarProducts || [])
                .map((item) => item.productId)
                .filter(Boolean),
          ]),
        ];

        const groupDocuments = [];
        groupDocuments.push({
          id: sourceProductId,
          ref: sourceProductRef,
          data: sourceData,
        });
        for (const groupId of groupIds) {
          if (groupId === sourceProductId) continue;

          const groupRef = productsCollection.doc(groupId);
          const groupDoc = await transaction.get(groupRef);

          if (groupDoc.exists) {
            groupDocuments.push({
              id: groupId,
              ref: groupRef,
              data: groupDoc.data(),
            });
          }
        }

        similarProducts = groupDocuments.map((item) =>
          createSimilarProductEntry(item.id, item.data),
        );
        similarProducts.push(
            createSimilarProductEntry(productRef.id, {
              quantity,
              unit,
            }),
        );
        groupDocuments.forEach((item) => {
          groupUpdates.push(item.ref);
        });
      } else {
        similarProducts = [
          createSimilarProductEntry(productRef.id, {
            quantity,
            unit,
          }),
        ];
      }

      const initialBatches = Array.isArray(distributorPrice) ?
        normalizeBatches({distributorPrice}) :
        (distributorPrice !== "" &&
          distributorPrice !== null &&
          distributorPrice !== undefined &&
          Number(stock) > 0) ?
          [{
            date: Timestamp.now(),
            price: Number(distributorPrice),
            purchaseId: "INITIAL",
            stock: Number(stock),
          }] :
          [];

      const newProductData = {
        docId: productRef.id,
        productId: productID,
        productName,
        productSKU,
        productType,
        productTypeId: productTypeId ?? "",
        order: order !== undefined && order !== null ? Number(order) : newCounterId,
        category,
        categoryId,
        subCategory,
        subCategoryId,
        brand,
        brandId,
        productCategory,
        schemes: productSchemes,
        schemeIds: productSchemeIds,
        relatedProduct: relatedProduct || [],
        details: details ?? {},
        isActive: isActive ?? true,
        taxApplicable: taxApplicable ?? false,
        taxPercentage: taxApplicable ? Number(taxPercentage) : null,
        productVisible: productVisible ?? true,
        codeLetters,
        codeNumber,
        hsnCode: hsnCode ?? "",
        quantity,
        unit,
        stock,
        mrp,
        offerPrice: offerPrice === "" || offerPrice === undefined ? null : offerPrice,
        distributorPrice: initialBatches,
        thumbnail: thumbnail ?? "",
        images: images || [],
        similarProducts,
        searchKey: productName.toLowerCase(),
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),

        ...(sourceProductId ? {sourceProductId} : {}),
      };

      groupUpdates.forEach((ref) => {
        transaction.update(ref, {
          similarProducts,
          updatedAt: FieldValue.serverTimestamp(),
        });
      });

      transaction.set(counterRef, {
        counter: newCounterId,
        updatedAt: FieldValue.serverTimestamp(),
      }, {merge: true});

      transaction.set(productRef, newProductData);
    });

    return {
      success: true,
      message: sourceProductId ?
        "Similar product added successfully" :
        "Product added successfully",
      data: {
        productDocId: productRef.id,
        productID,
        sourceProductId: sourceProductId || null,
      },
    };
  } catch (error) {
    console.error("Error adding product:", error);

    return {
      success: false,
      message: error.message || "Failed to add product",
    };
  }
};

const editProductService = async (data) => {
  try {
    const {productDocId, fields} = data;

    const productsCollection = db.collection("products");
    const productRef = productsCollection.doc(productDocId);

    await db.runTransaction(async (transaction) => {
      const productDoc = await transaction.get(productRef);

      if (!productDoc.exists) {
        throw new Error("Product not found");
      }

      const existingProduct = productDoc.data();

      const updatedFields = {
        ...fields,
        updatedAt: FieldValue.serverTimestamp(),
      };

      if (Array.isArray(fields.distributorPrice)) {
        updatedFields.distributorPrice = normalizeBatches({
          distributorPrice: fields.distributorPrice,
        });
      } else if (Array.isArray(existingProduct.distributorPrice)) {
        // Preserve existing FIFO purchase batches when general product edits send scalar/empty distributorPrice
        delete updatedFields.distributorPrice;

        if (fields.stock !== undefined) {
          const prevStock = Number(existingProduct.stock ?? 0);
          const nextStock = Number(fields.stock);
          const delta = nextStock - prevStock;
          const currentBatches = normalizeBatches(existingProduct);

          if (delta < 0) {
            const {remainingBatches} = consumeFifoBatches(currentBatches, Math.abs(delta));
            updatedFields.distributorPrice = remainingBatches;
          } else if (delta > 0) {
            const latestPrice = currentBatches.length > 0 ?
              Number(currentBatches[currentBatches.length - 1].price || 0) :
              0;
            updatedFields.distributorPrice = addPurchaseBatch(currentBatches, {
              date: Timestamp.now(),
              price: latestPrice,
              purchaseId: `MANUAL_${Date.now()}`,
              stock: delta,
            });
          }
        }
      } else if (
        fields.distributorPrice === "" ||
        fields.distributorPrice === null
      ) {
        updatedFields.distributorPrice = [];
      } else if (fields.distributorPrice !== undefined) {
        const nextStock = Number(fields.stock ?? existingProduct.stock ?? 0);
        updatedFields.distributorPrice = nextStock > 0 ? [{
          date: Timestamp.now(),
          price: Number(fields.distributorPrice),
          purchaseId: "INITIAL",
          stock: nextStock,
        }] : [];
      }

      if (fields.taxApplicable === false && fields.taxPercentage === undefined) {
        updatedFields.taxPercentage = null;
      }

      if (fields.relatedProduct !== undefined) {
        updatedFields.relatedProduct = (fields.relatedProduct || [])
            .filter((item) => item?.productId && item.productId !== productDocId);
      }

      if (fields.schemes !== undefined) {
        updatedFields.schemes = fields.schemes || [];

        updatedFields.schemeIds = fields.schemes.map(
            (scheme) => scheme.schemeId,
        );
      } else if (fields.schemeIds !== undefined) {
        updatedFields.schemeIds = fields.schemeIds || [];
      }

      if (
        fields.codeLetters !== undefined ||
        fields.codeNumber !== undefined
      ) {
        updatedFields.productId =
          `${fields.codeLetters ?? existingProduct.codeLetters}${
            fields.codeNumber ?? existingProduct.codeNumber
          }`;
      }

      if (fields.productName !== undefined) {
        updatedFields.searchKey = fields.productName.toLowerCase();
      }

      const effectiveMrp = fields.mrp !== undefined ?
        fields.mrp :
        existingProduct.mrp;
      const effectiveOfferPrice = fields.offerPrice !== undefined ?
        fields.offerPrice :
        existingProduct.offerPrice;
      const effectiveSchemes = updatedFields.schemes !== undefined ?
        updatedFields.schemes :
        (existingProduct.schemes || []);
      const effectiveTaxApplicable = fields.taxApplicable !== undefined ?
        fields.taxApplicable :
        existingProduct.taxApplicable;
      const effectiveTaxPercentage = updatedFields.taxPercentage !== undefined ?
        updatedFields.taxPercentage :
        existingProduct.taxPercentage;

      if (
        effectiveMrp !== undefined &&
        effectiveMrp !== null &&
        effectiveOfferPrice !== undefined &&
        effectiveOfferPrice !== null &&
        Number(effectiveOfferPrice) > Number(effectiveMrp)
      ) {
        throw new Error("Offer price cannot be greater than MRP.");
      }

      if (
        effectiveMrp !== undefined &&
        effectiveMrp !== null &&
        Array.isArray(effectiveSchemes) &&
        effectiveSchemes.some(
            (scheme) => Number(scheme.offerPrice) > Number(effectiveMrp),
        )
      ) {
        throw new Error("Scheme offer price cannot be greater than MRP.");
      }

      if (effectiveTaxApplicable === true) {
        const taxNum = Number(effectiveTaxPercentage);
        if (
          effectiveTaxPercentage === "" ||
          effectiveTaxPercentage === null ||
          effectiveTaxPercentage === undefined ||
          Number.isNaN(taxNum) ||
          taxNum <= 0 ||
          taxNum > 100
        ) {
          throw new Error(
              "Tax percentage must be greater than 0 and at most 100 when tax is applicable.",
          );
        }
      }

      const existingSimilarProducts =
        existingProduct.similarProducts || [];

      const groupIds = [
        ...new Set([
          productDocId,
          ...existingSimilarProducts
              .map((item) => item.productId)
              .filter(Boolean),
        ]),
      ];

      const nextProductId = updatedFields.productId;
      const productIdChanged = nextProductId !== undefined &&
        nextProductId !== existingProduct.productId;
      const skuChanged = fields.productSKU !== undefined &&
        fields.productSKU !== existingProduct.productSKU;

      if (productIdChanged || skuChanged) {
        await assertUniqueProductIdentifiers(transaction, productsCollection, {
          productID: productIdChanged ? nextProductId : null,
          productSKU: skuChanged ? fields.productSKU : null,
          excludeIds: skuChanged ? groupIds : [productDocId],
          checkSku: skuChanged,
        });
      }

      const similarFieldsChanged =
        (fields.quantity !== undefined &&
          fields.quantity !== existingProduct.quantity) ||
        (fields.unit !== undefined &&
          fields.unit !== existingProduct.unit);

      if (!similarFieldsChanged) {
        transaction.update(productRef, updatedFields);
        return;
      }

      const groupDocuments = [];
      groupDocuments.push({
        id: productDocId,
        ref: productRef,
        data: existingProduct,
      });
      for (const groupId of groupIds) {
        if (groupId === productDocId) continue;

        const groupRef = productsCollection.doc(groupId);
        const groupDoc = await transaction.get(groupRef);

        if (groupDoc.exists) {
          groupDocuments.push({
            id: groupId,
            ref: groupRef,
            data: groupDoc.data(),
          });
        }
      }
      const updatedGroupArray = groupDocuments.map((item) => {
        const productData = item.id === productDocId ?
          {
            ...existingProduct,
            ...fields,
          } :
          item.data;

        return createSimilarProductEntry(item.id, productData);
      });

      groupDocuments.forEach((item) => {
        if (item.id === productDocId) {
          transaction.update(productRef, {
            ...updatedFields,
            similarProducts: updatedGroupArray,
          });
        } else {
          transaction.update(item.ref, {
            similarProducts: updatedGroupArray,
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      });
    });

    return {
      success: true,
      message: "Product updated successfully",
      data: {
        productDocId,
      },
    };
  } catch (error) {
    console.error("Error updating product:", error);

    return {
      success: false,
      message: error.message || "Failed to update product",
    };
  }
};
const deleteProductService = async (data) => {
  try {
    const {productDocId} = data;

    const productsCollection = db.collection("products");
    const productRef = productsCollection.doc(productDocId);

    await db.runTransaction(async (transaction) => {
      const productDoc = await transaction.get(productRef);

      if (!productDoc.exists) {
        throw new Error("Product not found");
      }

      const productData = productDoc.data();
      const similarProducts = productData.similarProducts || [];

      const groupIds = [
        ...new Set(
            similarProducts
                .map((item) => item.productId)
                .filter((id) => id && id !== productDocId),
        ),
      ];

      const groupDocuments = [];
      for (const groupId of groupIds) {
        const groupRef = productsCollection.doc(groupId);
        const groupDoc = await transaction.get(groupRef);

        if (groupDoc.exists) {
          groupDocuments.push({
            id: groupId,
            ref: groupRef,
            data: groupDoc.data(),
          });
        }
      }

      const remainingSimilarProducts = groupDocuments.map((item) =>
        createSimilarProductEntry(item.id, item.data),
      );

      groupDocuments.forEach((item) => {
        transaction.update(item.ref, {
          similarProducts: remainingSimilarProducts,
          updatedAt: FieldValue.serverTimestamp(),
        });
      });

      transaction.delete(productRef);
    });

    return {
      success: true,
      message: "Product deleted successfully",
      data: {
        productDocId,
      },
    };
  } catch (error) {
    console.error("Error deleting product:", error);

    return {
      success: false,
      message: error.message || "Failed to delete product",
    };
  }
};


const reorderProductsService = async (data) => {
  const {orders} = data;
  try {
    const productsCollection = db.collection("products");
    const chunkSize = 400;

    for (let i = 0; i < orders.length; i += chunkSize) {
      const batch = db.batch();
      const chunk = orders.slice(i, i + chunkSize);
      chunk.forEach(({id, order}) => {
        batch.update(productsCollection.doc(id), {
          order: Number(order),
          updatedAt: FieldValue.serverTimestamp(),
        });
      });
      await batch.commit();
    }

    return {
      success: true,
      message: "Product order updated successfully.",
    };
  } catch (error) {
    console.error("Error reordering products:", error);
    return {
      success: false,
      message: error.message || "Failed to update product order",
    };
  }
};

const bulkUploadProductsService = async (data) => {
  const items = Array.isArray(data.products) ? data.products : [];
  try {
    const productsCollection = db.collection("products");
    const counterRef = db.collection("configurations").doc("product");

    const [
      productTypesSnap,
      categoriesSnap,
      subCategoriesSnap,
      brandsSnap,
      schemesSnap,
      deliverySettingsSnap,
      existingProductsSnap,
      counterDoc,
      productTypeCountSnap,
      categoryCountSnap,
      brandCountSnap,
      productCountSnap,
    ] = await Promise.all([
      db.collection("productTypes").get(),
      db.collection("category").get(),
      db.collection("subCategory").get(),
      db.collection("brand").get(),
      db.collection("schemes").get(),
      db.collection("delivery_settings").get(),
      productsCollection.select("productId").get(),
      counterRef.get(),
      db.collection("productTypes").count().get(),
      db.collection("category").count().get(),
      db.collection("brand").count().get(),
      productsCollection.count().get(),
    ]);

    const productTypeMap = new Map(
        productTypesSnap.docs.map((doc) => [doc.id, doc.data()]),
    );
    const productTypeByName = new Map();
    let productTypeMaxOrder = productTypeCountSnap.data().count || 0;
    productTypesSnap.docs.forEach((doc) => {
      const docData = doc.data() || {};
      const key = String(docData.searchKey || docData.productTypeName || "")
          .trim()
          .toLowerCase();
      if (key && !productTypeByName.has(key)) {
        productTypeByName.set(key, {id: doc.id, ...docData});
      }
    });

    const categoryMap = new Map(
        categoriesSnap.docs.map((doc) => [doc.id, doc.data()]),
    );
    const categoryByName = new Map();
    let categoryMaxOrder = categoryCountSnap.data().count || 0;
    categoriesSnap.docs.forEach((doc) => {
      const docData = doc.data() || {};
      const key = String(docData.searchKey || docData.categoryName || "")
          .trim()
          .toLowerCase();
      if (key && !categoryByName.has(key)) {
        categoryByName.set(key, {id: doc.id, ...docData});
      }
    });

    const subCategoryMap = new Map(
        subCategoriesSnap.docs.map((doc) => [doc.id, doc.data()]),
    );
    const subCategoryByKey = new Map();
    const subCountByCat = new Map();
    subCategoriesSnap.docs.forEach((doc) => {
      const docData = doc.data() || {};
      const catId = String(docData.categoryId || "").trim();
      const nameKey = String(docData.searchKey || docData.subCategoryName || "")
          .trim()
          .toLowerCase();
      if (catId && nameKey && !subCategoryByKey.has(`${catId}::${nameKey}`)) {
        subCategoryByKey.set(`${catId}::${nameKey}`, {id: doc.id, ...docData});
      }
      if (catId) {
        subCountByCat.set(catId, (subCountByCat.get(catId) || 0) + 1);
      }
    });

    const brandMap = new Map(
        brandsSnap.docs.map((doc) => [doc.id, doc.data()]),
    );
    const brandByName = new Map();
    let brandMaxOrder = brandCountSnap.data().count || 0;
    brandsSnap.docs.forEach((doc) => {
      const docData = doc.data() || {};
      const key = String(docData.searchKey || docData.brandName || "")
          .trim()
          .toLowerCase();
      if (key && !brandByName.has(key)) {
        brandByName.set(key, {id: doc.id, ...docData});
      }
    });

    const schemeByNameMap = new Map(
        schemesSnap.docs.map((doc) => [
          String(doc.data()?.schemeName || "").trim().toLowerCase(),
          {id: doc.id, ...doc.data()},
        ]),
    );
    const deliverySettingByKey = new Map(
        deliverySettingsSnap.docs.map((doc) => [
          doc.id.trim().toLowerCase(),
          doc.id,
        ]),
    );

    const existingProductIds = new Set();
    let maxOrder = productCountSnap.data().count || 0;

    existingProductsSnap.docs.forEach((doc) => {
      const docData = doc.data() || {};
      if (docData.productId) {
        existingProductIds.add(String(docData.productId).toUpperCase());
      }
    });

    let nextCounterId = (counterDoc.exists ? counterDoc.data()?.counter : 0) || 0;
    const validRecords = [];
    const catalogRecords = [];
    const failedProducts = [];

    for (let index = 0; index < items.length; index++) {
      const item = items[index] || {};
      let productTypeId = String(item.productTypeId || "").trim();
      let productTypeName = String(item.productType || "").trim();
      let categoryId = String(item.categoryId || "").trim();
      let categoryName = String(item.category || "").trim();
      let subCategoryId = String(item.subCategoryId || "").trim();
      let subCategoryName = String(item.subCategory || "").trim();
      let brandId = String(item.brandId || "").trim();
      let brandName = String(item.brand || "").trim();

      const missingOrInvalid = [];
      const stagedCatalogOps = [];

      // 1. Resolve or auto-create Product Type
      if (productTypeId) {
        if (!productTypeMap.has(productTypeId)) {
          missingOrInvalid.push(`productTypeId (${productTypeId})`);
        } else if (!productTypeName) {
          productTypeName = productTypeMap.get(productTypeId)?.productTypeName || "";
        }
      } else if (productTypeName) {
        const existingPt = productTypeByName.get(productTypeName.toLowerCase());
        if (existingPt) {
          productTypeId = existingPt.id;
          productTypeName = existingPt.productTypeName || productTypeName;
        } else {
          const newPtRef = db.collection("productTypes").doc();
          productTypeMaxOrder += 1;
          const newPtData = {
            productTypeName,
            status: true,
            order: productTypeMaxOrder,
            searchKey: productTypeName.toLowerCase(),
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          };
          productTypeId = newPtRef.id;
          stagedCatalogOps.push(() => {
            productTypeMap.set(newPtRef.id, newPtData);
            productTypeByName.set(newPtData.searchKey, {id: newPtRef.id, ...newPtData});
            catalogRecords.push({ref: newPtRef, data: newPtData});
          });
        }
      } else {
        missingOrInvalid.push("productTypeId / productType (empty)");
      }

      // 2. Resolve or auto-create Category
      if (categoryId) {
        if (!categoryMap.has(categoryId)) {
          missingOrInvalid.push(`categoryId (${categoryId})`);
        } else if (!categoryName) {
          categoryName = categoryMap.get(categoryId)?.categoryName || "";
        }
      } else if (categoryName) {
        const existingCat = categoryByName.get(categoryName.toLowerCase());
        if (existingCat) {
          categoryId = existingCat.id;
          categoryName = existingCat.categoryName || categoryName;
        } else {
          const newCatRef = db.collection("category").doc();
          categoryMaxOrder += 1;
          const newCatData = {
            categoryName,
            image: "",
            status: true,
            order: categoryMaxOrder,
            searchKey: categoryName.toLowerCase(),
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          };
          categoryId = newCatRef.id;
          stagedCatalogOps.push(() => {
            categoryMap.set(newCatRef.id, newCatData);
            categoryByName.set(newCatData.searchKey, {id: newCatRef.id, ...newCatData});
            catalogRecords.push({ref: newCatRef, data: newCatData});
          });
        }
      } else {
        missingOrInvalid.push("categoryId / category (empty)");
      }

      // 3. Resolve or auto-create Subcategory (scoped to resolved categoryId)
      if (subCategoryId) {
        if (!subCategoryMap.has(subCategoryId)) {
          missingOrInvalid.push(`subCategoryId (${subCategoryId})`);
        } else if (!subCategoryName) {
          subCategoryName = subCategoryMap.get(subCategoryId)?.subCategoryName || "";
        }
      } else if (subCategoryName && categoryId) {
        const subKey = `${categoryId}::${subCategoryName.toLowerCase()}`;
        const existingSub = subCategoryByKey.get(subKey);
        if (existingSub) {
          subCategoryId = existingSub.id;
          subCategoryName = existingSub.subCategoryName || subCategoryName;
        } else {
          const newSubRef = db.collection("subCategory").doc();
          const nextSubOrder = (subCountByCat.get(categoryId) || 0) + 1;
          subCountByCat.set(categoryId, nextSubOrder);
          const newSubData = {
            categoryId,
            subCategoryName,
            status: true,
            order: nextSubOrder,
            searchKey: subCategoryName.toLowerCase(),
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          };
          subCategoryId = newSubRef.id;
          stagedCatalogOps.push(() => {
            subCategoryMap.set(newSubRef.id, newSubData);
            subCategoryByKey.set(subKey, {id: newSubRef.id, ...newSubData});
            catalogRecords.push({ref: newSubRef, data: newSubData});
          });
        }
      } else {
        missingOrInvalid.push("subCategoryId / subCategory (empty)");
      }

      // 4. Resolve or auto-create Brand
      if (brandId) {
        if (!brandMap.has(brandId)) {
          missingOrInvalid.push(`brandId (${brandId})`);
        } else if (!brandName) {
          brandName = brandMap.get(brandId)?.brandName || "";
        }
      } else if (brandName) {
        const existingBrand = brandByName.get(brandName.toLowerCase());
        if (existingBrand) {
          brandId = existingBrand.id;
          brandName = existingBrand.brandName || brandName;
        } else {
          const newBrandRef = db.collection("brand").doc();
          brandMaxOrder += 1;
          const newBrandData = {
            brandName,
            image: "",
            status: true,
            order: brandMaxOrder,
            searchKey: brandName.toLowerCase(),
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          };
          brandId = newBrandRef.id;
          stagedCatalogOps.push(() => {
            brandMap.set(newBrandRef.id, newBrandData);
            brandByName.set(newBrandData.searchKey, {id: newBrandRef.id, ...newBrandData});
            catalogRecords.push({ref: newBrandRef, data: newBrandData});
          });
        }
      } else {
        missingOrInvalid.push("brandId / brand (empty)");
      }

      if (missingOrInvalid.length > 0) {
        failedProducts.push({
          rowIndex: index,
          reason: `ID not found in DB: ${missingOrInvalid.join(", ")}`,
        });
        continue;
      }

      const schemeEntries = Array.isArray(item.schemeEntries) ?
        item.schemeEntries :
        [];
      const resolvedSchemes = [];
      const resolvedSchemeIds = [];
      const seenSchemeIds = new Set();
      let schemeError = null;

      for (const entry of schemeEntries) {
        const rawSchemeName = String(entry?.schemeName || "").trim();
        if (!rawSchemeName) continue;
        const matchedScheme = schemeByNameMap.get(rawSchemeName.toLowerCase());
        if (!matchedScheme) {
          schemeError = `Scheme not found in DB: ${rawSchemeName}`;
          break;
        }
        const parsedOfferPrice = Number(entry.offerPrice);
        if (
          entry.offerPrice === "" ||
          entry.offerPrice === null ||
          entry.offerPrice === undefined ||
          !Number.isFinite(parsedOfferPrice) ||
          parsedOfferPrice < 0
        ) {
          schemeError = `Invalid offer price for scheme "${rawSchemeName}": ${entry.offerPrice}`;
          break;
        }
        if (seenSchemeIds.has(matchedScheme.id)) {
          schemeError = `Duplicate scheme column: ${rawSchemeName}`;
          break;
        }
        seenSchemeIds.add(matchedScheme.id);
        resolvedSchemes.push({
          schemeId: matchedScheme.id,
          offerPrice: parsedOfferPrice,
        });
        resolvedSchemeIds.push(matchedScheme.id);
      }

      if (schemeError) {
        failedProducts.push({
          rowIndex: index,
          reason: schemeError,
        });
        continue;
      }

      const rawProductCategory = Array.isArray(item.productCategory) ?
        item.productCategory.map((v) => String(v || "").trim()).filter(Boolean) :
        [];
      if (rawProductCategory.length === 0) {
        failedProducts.push({
          rowIndex: index,
          reason: "Product Category is required (must match delivery_settings).",
        });
        continue;
      }
      const resolvedProductCategory = [];
      const invalidDeliveryCategories = [];
      for (const catVal of rawProductCategory) {
        const matched = deliverySettingByKey.get(catVal.toLowerCase());
        if (!matched) {
          invalidDeliveryCategories.push(catVal);
        } else if (!resolvedProductCategory.includes(matched)) {
          resolvedProductCategory.push(matched);
        }
      }
      if (invalidDeliveryCategories.length > 0) {
        failedProducts.push({
          rowIndex: index,
          reason: `Invalid Product Category (not in delivery_settings): ${invalidDeliveryCategories.join(", ")}`,
        });
        continue;
      }

      const rawDistPrice = item.distributorPrice;
      const hasValidDistPrice =
        rawDistPrice !== undefined &&
        rawDistPrice !== null &&
        rawDistPrice !== "" &&
        (Array.isArray(rawDistPrice) ||
          (Number.isFinite(Number(rawDistPrice)) && Number(rawDistPrice) >= 0));
      if (!hasValidDistPrice) {
        failedProducts.push({
          rowIndex: index,
          reason: "Distributor Price (€) is required and must be >= 0.",
        });
        continue;
      }

      const candidateFields = {
        ...item,
        productCategory: resolvedProductCategory,
        ...(schemeEntries.length > 0 ? {
          schemes: resolvedSchemes,
          schemeIds: resolvedSchemeIds,
        } : {}),
        productTypeId,
        productType: productTypeName,
        categoryId,
        category: categoryName,
        subCategoryId,
        subCategory: subCategoryName,
        brandId,
        brand: brandName,
      };

      const validationResult = setProductValidator(candidateFields);
      if (!validationResult.success) {
        failedProducts.push({
          rowIndex: index,
          reason: (validationResult.error || ["Validation failed"]).join("; "),
        });
        continue;
      }

      const valid = validationResult.data;
      const productID = `${valid.codeLetters}${valid.codeNumber}`;
      const skuNum = Number(valid.productSKU);

      if (existingProductIds.has(productID)) {
        failedProducts.push({
          rowIndex: index,
          reason: `Product ID "${productID}" already exists.`,
        });
        continue;
      }

      stagedCatalogOps.forEach((applyOp) => applyOp());
      existingProductIds.add(productID);
      nextCounterId += 1;
      maxOrder += 1;

      const productRef = productsCollection.doc();
      const initialBatches = Array.isArray(valid.distributorPrice) ?
        normalizeBatches({distributorPrice: valid.distributorPrice}) :
        (valid.distributorPrice !== "" &&
          valid.distributorPrice !== null &&
          valid.distributorPrice !== undefined &&
          Number(valid.stock) > 0) ?
          [{
            date: Timestamp.now(),
            price: Number(valid.distributorPrice),
            purchaseId: "INITIAL",
            stock: Number(valid.stock),
          }] :
          [];

      const productSchemes = valid.schemes || [];
      const productSchemeIds = valid.schemes !== undefined ?
        productSchemes.map((scheme) => scheme.schemeId) :
        (valid.schemeIds || []);

      const newProductData = {
        docId: productRef.id,
        productId: productID,
        productName: valid.productName,
        productSKU: skuNum,
        productType: valid.productType,
        productTypeId,
        order: valid.order !== undefined && valid.order !== null ?
          Number(valid.order) :
          maxOrder,
        category: valid.category,
        categoryId,
        subCategory: valid.subCategory,
        subCategoryId,
        brand: valid.brand,
        brandId,
        productCategory: valid.productCategory,
        schemes: productSchemes,
        schemeIds: productSchemeIds,
        relatedProduct: valid.relatedProduct || [],
        details: valid.details ?? {},
        isActive: valid.isActive ?? true,
        taxApplicable: valid.taxApplicable ?? false,
        taxPercentage: valid.taxApplicable ? Number(valid.taxPercentage) : null,
        productVisible: valid.productVisible ?? true,
        codeLetters: valid.codeLetters,
        codeNumber: valid.codeNumber,
        hsnCode: valid.hsnCode ?? "",
        quantity: valid.quantity,
        unit: valid.unit,
        stock: valid.stock,
        mrp: valid.mrp,
        offerPrice:
          valid.offerPrice === "" || valid.offerPrice === undefined ?
            null :
            valid.offerPrice,
        distributorPrice: initialBatches,
        thumbnail: valid.thumbnail ?? "",
        images: valid.images || [],
        similarProducts: [
          createSimilarProductEntry(productRef.id, {
            quantity: valid.quantity,
            unit: valid.unit,
          }),
        ],
        searchKey: valid.productName.toLowerCase(),
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      };

      validRecords.push({ref: productRef, data: newProductData});
    }

    const allRecords = [...catalogRecords, ...validRecords];
    const chunkSize = 400;
    for (let i = 0; i < allRecords.length; i += chunkSize) {
      const batch = db.batch();
      const chunk = allRecords.slice(i, i + chunkSize);
      chunk.forEach(({ref, data: docData}) => {
        batch.set(ref, docData);
      });
      if (i + chunkSize >= allRecords.length && validRecords.length > 0) {
        batch.set(
            counterRef,
            {
              counter: nextCounterId,
              updatedAt: FieldValue.serverTimestamp(),
            },
            {merge: true},
        );
      }
      await batch.commit();
    }

    return {
      success: true,
      insertedCount: validRecords.length,
      failedCount: failedProducts.length,
      failedProducts,
      message: `Uploaded ${validRecords.length} product(s). ${failedProducts.length} failed.`,
    };
  } catch (error) {
    console.error("Error in bulkUploadProductsService:", error);
    return {
      success: false,
      message: error.message || "Bulk product upload failed",
    };
  }
};

export {
  addProductService,
  editProductService,
  deleteProductService,
  reorderProductsService,
  bulkUploadProductsService,
};
