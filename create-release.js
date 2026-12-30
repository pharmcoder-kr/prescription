const axios = require('axios');
const fs = require('fs');
const path = require('path');

const GITHUB_TOKEN = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
const OWNER = 'pharmcoder-kr';
const REPO = 'prescription';
const VERSION = '1.3.62';
const TAG = `v${VERSION}`;
const RELEASE_TITLE = `v${VERSION} - 온팜 처방전 연동`;

async function createRelease() {
  if (!GITHUB_TOKEN) {
    console.error('❌ GitHub Token이 필요합니다!');
    console.error('환경 변수 GH_TOKEN 또는 GITHUB_TOKEN을 설정해주세요.');
    process.exit(1);
  }

  const releaseNotes = `## v${VERSION}: 온팜 처방전 연동

### 주요 변경사항 (PC)
- **처방조제프로그램에 온팜 추가**: 설정에서 온팜을 선택하면 온팜 TXT 처방전을 연동합니다
- **온팜 JVP 양식 파싱**: \`|JVPHEAD|\`/\`|JVMHEAD|\` 고정폭 TXT에서 환자명, 접수일, 약품코드, 1회량·횟수·일수를 읽습니다
- **용량 해석**: \`5  32.5\`는 5일·1일 3회·1회 2.5mL이며, 뒤의 \`2.5  2.5  2.5\`는 아침·점심·저녁 용량입니다
- **파일명/날짜**: \`O122900211.txt\`처럼 파일명이 날짜로 시작하지 않아도 본문 \`YYYYMMDD\`로 접수일을 잡습니다
- **분주 직후 블랙박스**: 접수 즉시 PC 스냅샷을 남겨 리셋 전 구간을 보존합니다

### 사용 방법
- 설정 → 처방조제프로그램에서 **온팜**을 선택한 뒤, 온팜이 저장하는 TXT 폴더를 처방전 경로로 지정하세요

### 참고
- PM3000, 팜플러스20, 유팜, 이팜 연동은 기존과 동일합니다

## 설치 방법
아래의 \`auto-syrup-setup-${VERSION}.exe\` 파일을 다운로드하여 실행하세요.

## 업데이트 방법
기존 사용자는 프로그램 실행 시 자동으로 업데이트 알림을 받습니다.`;

  try {
    console.log('===========================================');
    console.log('📦 GitHub Release 생성 시작');
    console.log('===========================================');
    console.log(`Repository: ${OWNER}/${REPO}`);
    console.log(`Version: ${VERSION}`);
    console.log(`Tag: ${TAG}`);
    console.log('');

    const apiHeaders = {
      Authorization: `token ${GITHUB_TOKEN}`,
      Accept: 'application/vnd.github.v3+json'
    };

    console.log('1️⃣  기존 Release 확인 중...');
    let releaseId;
    let uploadUrl;

    const existingReleases = await axios.get(
      `https://api.github.com/repos/${OWNER}/${REPO}/releases`,
      { headers: apiHeaders }
    );

    const existing = existingReleases.data.find((release) => release.tag_name === TAG);

    if (existing) {
      console.log(`✅ 기존 Release 발견 (ID: ${existing.id})`);
      releaseId = existing.id;
      uploadUrl = existing.upload_url.replace('{?name,label}', '');

      await axios.patch(
        `https://api.github.com/repos/${OWNER}/${REPO}/releases/${releaseId}`,
        {
          name: RELEASE_TITLE,
          body: releaseNotes,
          draft: false
        },
        { headers: apiHeaders }
      );
      console.log('✅ Release 내용 업데이트 완료');
    } else {
      console.log('📦 새 Release 생성 중...');
      const releaseResponse = await axios.post(
        `https://api.github.com/repos/${OWNER}/${REPO}/releases`,
        {
          tag_name: TAG,
          name: RELEASE_TITLE,
          body: releaseNotes,
          draft: false,
          prerelease: false
        },
        { headers: apiHeaders }
      );
      releaseId = releaseResponse.data.id;
      uploadUrl = releaseResponse.data.upload_url.replace('{?name,label}', '');
      console.log(`✅ Release 생성 완료 (ID: ${releaseId})`);
    }

    console.log('');

    const filesToUpload = [
      {
        path: `release/auto-syrup-setup-${VERSION}.exe`,
        name: `auto-syrup-setup-${VERSION}.exe`,
        contentType: 'application/x-msdownload'
      },
      {
        path: `release/auto-syrup-setup-${VERSION}.exe.blockmap`,
        name: `auto-syrup-setup-${VERSION}.exe.blockmap`,
        contentType: 'application/octet-stream'
      },
      {
        path: 'release/latest.yml',
        name: 'latest.yml',
        contentType: 'text/yaml'
      }
    ];

    console.log('2️⃣  기존 에셋 확인 중...');
    try {
      const assetsResponse = await axios.get(
        `https://api.github.com/repos/${OWNER}/${REPO}/releases/${releaseId}/assets`,
        { headers: apiHeaders }
      );

      for (const asset of assetsResponse.data) {
        const shouldReplace = filesToUpload.some((f) => f.name === asset.name);
        if (shouldReplace) {
          console.log(`🗑️  기존 에셋 삭제: ${asset.name}`);
          await axios.delete(
            `https://api.github.com/repos/${OWNER}/${REPO}/releases/assets/${asset.id}`,
            { headers: apiHeaders }
          );
        }
      }
    } catch (e) {
      console.log(`⚠️  에셋 목록 조회/삭제 중 경고: ${e.message}`);
    }

    console.log('');
    console.log('3️⃣  파일 업로드 중...');

    for (const file of filesToUpload) {
      const filePath = path.join(__dirname, file.path);
      if (!fs.existsSync(filePath)) {
        console.log(`⚠️  파일 없음 (건너뜀): ${file.path}`);
        continue;
      }

      const fileSize = fs.statSync(filePath).size;
      console.log(`📤 업로드: ${file.name} (${(fileSize / 1024 / 1024).toFixed(2)} MB)`);

      const fileData = fs.readFileSync(filePath);
      await axios.post(`${uploadUrl}?name=${encodeURIComponent(file.name)}`, fileData, {
        headers: {
          ...apiHeaders,
          'Content-Type': file.contentType,
          'Content-Length': fileSize
        },
        maxContentLength: Infinity,
        maxBodyLength: Infinity
      });
      console.log(`✅ 업로드 완료: ${file.name}`);
    }

    console.log('');
    console.log('===========================================');
    console.log('🎉 Release 완료!');
    console.log(`🔗 https://github.com/${OWNER}/${REPO}/releases/tag/${TAG}`);
    console.log('===========================================');
  } catch (error) {
    console.error('❌ Release 실패:', error.response?.data || error.message);
    process.exit(1);
  }
}

createRelease();
