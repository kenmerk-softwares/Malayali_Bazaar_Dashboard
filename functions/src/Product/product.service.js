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
    {productID, productSKU, excludeIds = [], checkSku = true},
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

  if (checkSku && productSKU !== undefined && productSKU !== null) {
    const skuSnap = await transaction.get(
        productsCollection.where("productSKU", "==", productSKU).limit(5),
    );
    const duplicateSkuDoc = skuSnap.docs.find((doc) => !excluded.has(doc.id));
    if (duplicateSkuDoc) {
      throw new Error(`Product SKU "${productSKU}" already exists.`);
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
      existingProductsSnap,
      counterDoc,
    ] = await Promise.all([
      db.collection("productTypes").get(),
      db.collection("category").get(),
      db.collection("subCategory").get(),
      db.collection("brand").get(),
      productsCollection.select("productId", "productSKU", "order").get(),
      counterRef.get(),
    ]);

    const productTypeMap = new Map(
        productTypesSnap.docs.map((doc) => [doc.id, doc.data()]),
    );
    const categoryMap = new Map(
        categoriesSnap.docs.map((doc) => [doc.id, doc.data()]),
    );
    const subCategoryMap = new Map(
        subCategoriesSnap.docs.map((doc) => [doc.id, doc.data()]),
    );
    const brandMap = new Map(
        brandsSnap.docs.map((doc) => [doc.id, doc.data()]),
    );

    const existingProductIds = new Set();
    const existingSkus = new Set();
    let maxOrder = 0;

    existingProductsSnap.docs.forEach((doc) => {
      const docData = doc.data() || {};
      if (docData.productId) {
        existingProductIds.add(String(docData.productId).toUpperCase());
      }
      if (docData.productSKU !== undefined && docData.productSKU !== null) {
        existingSkus.add(Number(docData.productSKU));
      }
      const docOrder = Number(docData.order) || 0;
      if (docOrder > maxOrder) maxOrder = docOrder;
    });

    let nextCounterId = (counterDoc.exists ? counterDoc.data()?.counter : 0) || 0;
    const validRecords = [];
    const failedProducts = [];

    for (let index = 0; index < items.length; index++) {
      const item = items[index] || {};
      const productTypeId = String(item.productTypeId || "").trim();
      const categoryId = String(item.categoryId || "").trim();
      const subCategoryId = String(item.subCategoryId || "").trim();
      const brandId = String(item.brandId || "").trim();

      const missingOrInvalid = [];
      if (!productTypeId || !productTypeMap.has(productTypeId)) {
        missingOrInvalid.push(`productTypeId (${productTypeId || "empty"})`);
      }
      if (!categoryId || !categoryMap.has(categoryId)) {
        missingOrInvalid.push(`categoryId (${categoryId || "empty"})`);
      }
      if (!subCategoryId || !subCategoryMap.has(subCategoryId)) {
        missingOrInvalid.push(`subCategoryId (${subCategoryId || "empty"})`);
      }
      if (!brandId || !brandMap.has(brandId)) {
        missingOrInvalid.push(`brandId (${brandId || "empty"})`);
      }

      if (missingOrInvalid.length > 0) {
        failedProducts.push({
          rowIndex: index,
          reason: `ID not found in DB: ${missingOrInvalid.join(", ")}`,
        });
        continue;
      }

      const candidateFields = {
        ...item,
        productTypeId,
        productType:
          String(item.productType || "").trim() ||
          productTypeMap.get(productTypeId)?.productTypeName ||
          "",
        categoryId,
        category:
          String(item.category || "").trim() ||
          categoryMap.get(categoryId)?.categoryName ||
          "",
        subCategoryId,
        subCategory:
          String(item.subCategory || "").trim() ||
          subCategoryMap.get(subCategoryId)?.subCategoryName ||
          "",
        brandId,
        brand:
          String(item.brand || "").trim() ||
          brandMap.get(brandId)?.brandName ||
          "",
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
      if (existingSkus.has(skuNum)) {
        failedProducts.push({
          rowIndex: index,
          reason: `Product SKU "${skuNum}" already exists.`,
        });
        continue;
      }

      existingProductIds.add(productID);
      existingSkus.add(skuNum);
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

    const chunkSize = 400;
    for (let i = 0; i < validRecords.length; i += chunkSize) {
      const batch = db.batch();
      const chunk = validRecords.slice(i, i + chunkSize);
      chunk.forEach(({ref, data: docData}) => {
        batch.set(ref, docData);
      });
      if (i + chunkSize >= validRecords.length && validRecords.length > 0) {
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
