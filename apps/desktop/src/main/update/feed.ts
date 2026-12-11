/**
 * 설치 파일과 버전 정보(latest.yml)가 올라가 있는 곳. electron-builder.yml의 publish.url과 같아야 한다.
 * 앱이 새 버전을 확인하는 주소는 설치본 안의 app-update.yml(electron-builder가 publish.url로 만든다)에서 오고,
 * 여기 값은 직접 설치할 설치 파일의 주소가 이 아래에 있는지 확인하는 데 쓴다.
 */
export const RELEASES_URL = 'https://deeri-releases.s3.ap-northeast-2.amazonaws.com/';

/** 새 버전을 다시 확인하는 간격 */
export const UPDATE_CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000;
