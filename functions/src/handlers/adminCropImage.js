const { admin, safeLogMsg } = require('../config/init');
const sharp = require('sharp');
const path = require('path');
const os = require('os');
const fs = require('fs');

exports.adminCropImage = async (req, res) => {
  try {
    const bucket = admin.storage().bucket();
    const fileName = 'blog/1785115895408_fairdraw-real-followers-success.webp';
    const file = bucket.file(fileName);
    
    const tempLocalPath = path.join(os.tmpdir(), 'to_crop.webp');
    const tempWebpPath = path.join(os.tmpdir(), 'cropped_result.webp');
    
    await file.download({ destination: tempLocalPath });
    
    // Crop the image to remove the AI artifact on the right
    // Original is 1200x670. We'll extract the left 860px.
    await sharp(tempLocalPath)
      .extract({ left: 0, top: 0, width: 860, height: 670 })
      .webp({ quality: 85, effort: 6 })
      .toFile(tempWebpPath);

    await bucket.upload(tempWebpPath, {
      destination: fileName,
      metadata: {
        contentType: 'image/webp',
        cacheControl: 'public, max-age=31536000'
      }
    });

    fs.unlinkSync(tempLocalPath);
    fs.unlinkSync(tempWebpPath);

    res.status(200).send({
      message: 'Image cropped successfully'
    });

  } catch (error) {
    console.error('Error cropping image:', error);
    res.status(500).send(error.toString());
  }
};
