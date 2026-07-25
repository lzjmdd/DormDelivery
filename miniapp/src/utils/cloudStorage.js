import { CLOUDBASE_ENV_ID } from '../config/cloudbase';

export async function uploadCloudFile(localFilePath, folder = 'uploads', preferredExtension = '') {
  const pathExtension = localFilePath.split('?')[0].split('.').pop() || 'jpg';
  const extension = String(preferredExtension || pathExtension).toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
  const cloudPath = `${folder}/${Date.now()}-${Math.random().toString(16).slice(2)}.${extension}`;
  const result = await wx.cloud.uploadFile({ cloudPath, filePath: localFilePath, config: { env: CLOUDBASE_ENV_ID } });
  return { fileID: result.fileID, cloudPath };
}

export async function openCloudAttachment(attachment) {
  const fileID = String(attachment?.fileId || '').trim();
  if (!fileID.startsWith('cloud://')) throw new Error('附件地址无效');

  const extension = String(attachment?.extension || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const fallbackName = extension ? `附件.${extension}` : '附件';
  const originalName = String(attachment?.name || fallbackName)
    .trim()
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_') || fallbackName;
  const attachmentDirectory = `${wx.env.USER_DATA_PATH}/order-attachments`;
  const namedFilePath = `${attachmentDirectory}/${originalName}`;
  const fileSystem = wx.getFileSystemManager();

  await new Promise((resolve, reject) => {
    fileSystem.mkdir({
      dirPath: attachmentDirectory,
      recursive: true,
      success: resolve,
      fail: (error) => {
        if (String(error?.errMsg || '').includes('file already exists')) resolve();
        else reject(error);
      }
    });
  });

  try {
    const tempUrlResult = await wx.cloud.getTempFileURL({ fileList: [fileID] });
    const tempUrlItem = tempUrlResult.fileList?.find((item) => item.fileID === fileID);
    if (!tempUrlItem?.tempFileURL || tempUrlItem.status !== 0) throw new Error('附件临时地址获取失败');
    await new Promise((resolve, reject) => {
      wx.downloadFile({
        url: tempUrlItem.tempFileURL,
        filePath: namedFilePath,
        success: resolve,
        fail: reject
      });
    });
  } catch {
    const download = await wx.cloud.downloadFile({
      fileID,
      config: { env: CLOUDBASE_ENV_ID }
    });
    await new Promise((resolve, reject) => {
      fileSystem.copyFile({
        srcPath: download.tempFilePath,
        destPath: namedFilePath,
        success: resolve,
        fail: reject
      });
    });
  }

  await wx.openDocument({
    filePath: namedFilePath,
    ...(extension ? { fileType: extension } : {}),
    showMenu: true
  });
}
